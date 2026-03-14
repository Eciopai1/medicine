// main.js - ponto de entrada do MedCycle

import {
  db,
  addMedicamento,
  getMedicamentos,
  getMedicamentosAtivos,
  updateMedicamento,
  deleteMedicamento,
  markAsTaken,
  getHistoricoRecentes
} from './db.js';
import { calcularProximoHorario, getDosesDoDia, formatHora, hojeLocal } from './utils.js';

const form = document.getElementById('medicationForm');
const medicationsListEl = document.getElementById('medicationsList');
const timelineListEl = document.getElementById('timelineList');
const refreshTimelineBtn = document.getElementById('refreshTimeline');
const toastContainer = document.getElementById('toastContainer');
const historyListEl = document.getElementById('historyList');
const formErrorsEl = document.getElementById('formErrors');
const alarmToggleBtn = document.getElementById('alarmToggle');

let editingId = null;
let alarmEnabled = false;
let alarmIntervalId = null;
const notifiedKeys = new Set();
let audioCtx = null;

function ensureAudioContext() {
  if (!audioCtx && 'AudioContext' in window) {
    audioCtx = new AudioContext();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playBeep() {
  if (!audioCtx) return;
  const duration = 0.4;
  const now = audioCtx.currentTime;
  const oscillator = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();

  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(880, now);
  gainNode.gain.setValueAtTime(0.001, now);
  gainNode.gain.exponentialRampToValueAtTime(0.08, now + 0.05);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscillator.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  oscillator.start(now);
  oscillator.stop(now + duration);
}

async function ensureNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

async function triggerAlarmForDose(dose) {
  const title = 'Hora do medicamento';
  const body = `${dose.nomeMedicamento} – ${dose.dosagem} às ${formatHora(dose.dataHoraAgendada)}`;

  if (await ensureNotificationPermission()) {
    try {
      new Notification(title, { body });
    } catch {
      // Alguns navegadores móveis não permitem Notification diretamente
    }
  }
  playBeep();
  showToast(`Hora de tomar ${dose.nomeMedicamento}.`, 'info');
}

async function checkAlarmsWindow() {
  if (!alarmEnabled) return;
  const now = hojeLocal();
  const windowMs = 5 * 60 * 1000; // próximos 5 minutos
  const limit = new Date(now.getTime() + windowMs);
  const meds = (await getMedicamentosAtivos()).map(mapMedicamentoRow);
  const doses = meds.flatMap((m) => getDosesDoDia(m, now));

  for (const dose of doses) {
    const when = new Date(dose.dataHoraAgendada);
    if (when.getTime() < now.getTime() || when.getTime() > limit.getTime()) continue;
    const key = `${dose.medicamentoId}-${when.toISOString()}`;
    if (notifiedKeys.has(key)) continue;
    notifiedKeys.add(key);
    await triggerAlarmForDose(dose);
  }
}

function startAlarmLoop() {
  if (alarmIntervalId) return;
  checkAlarmsWindow();
  alarmIntervalId = setInterval(checkAlarmsWindow, 60 * 1000);
}

function stopAlarmLoop() {
  if (alarmIntervalId) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
}

function showToast(message, type = 'info') {
  if (!toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'mc-toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <span><strong>${type === 'error' ? 'Atenção' : 'MedCycle'}</strong> – ${message}</span>
    <button class="mc-toast-close" aria-label="Fechar aviso">&times;</button>
  `;
  toast.querySelector('.mc-toast-close').addEventListener('click', () => {
    toast.remove();
  });
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4000);
}

function parseFrequenciaHorarios(input) {
  if (!input) return [];
  return input
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function setupFrequenciaToggle() {
  const radios = document.querySelectorAll('input[name="frequenciaTipo"]');
  const intervaloWrapper = document.getElementById('frequenciaIntervaloWrapper');
  const horariosWrapper = document.getElementById('frequenciaHorariosWrapper');

  function updateVisibility() {
    const selected = document.querySelector('input[name="frequenciaTipo"]:checked');
    if (!selected) return;
    if (selected.value === 'intervalo') {
      intervaloWrapper.classList.remove('mc-field-hidden');
      horariosWrapper.classList.add('mc-field-hidden');
    } else {
      intervaloWrapper.classList.add('mc-field-hidden');
      horariosWrapper.classList.remove('mc-field-hidden');
    }
  }

  radios.forEach((r) => r.addEventListener('change', updateVisibility));
  updateVisibility();
}

function mapMedicamentoRow(row) {
  return {
    ...row,
    dataInicio: row.dataInicio ? new Date(row.dataInicio) : hojeLocal(),
    frequenciaHorarios: row.frequenciaHorarios || []
  };
}

async function renderMedicamentos() {
  const meds = (await getMedicamentos()).map(mapMedicamentoRow);
  medicationsListEl.innerHTML = '';

  if (meds.length === 0) {
    const li = document.createElement('li');
    li.className = 'mc-list-item';
    li.innerHTML =
      '<div class="mc-list-main"><span class="mc-list-title">Nenhum medicamento cadastrado ainda.</span><span class="mc-list-sub">Use o formulário acima para adicionar o primeiro.</span></div>';
    medicationsListEl.appendChild(li);
    return;
  }

  meds.forEach((med) => {
    const li = document.createElement('li');
    li.className = 'mc-list-item';
    li.setAttribute('aria-label', `${med.nome}, ${med.dosagem} ${med.unidadeDosagem}`);
    const freqLabel =
      med.frequenciaTipo === 'intervalo'
        ? `A cada ${med.frequenciaHoras}h`
        : `Horários: ${(med.frequenciaHorarios || []).join(', ')}`;
    const statusLabel = med.ativo === false ? 'Pausado' : `Estoque: ${med.estoqueAtual ?? 0}`;

    li.innerHTML = `
      <div class="mc-list-main">
        <span class="mc-list-title">${med.nome}</span>
        <span class="mc-list-sub">${med.dosagem} ${med.unidadeDosagem} · ${freqLabel}</span>
      </div>
      <div class="mc-list-actions">
        <button class="mc-button ghost mc-btn-small" type="button">Editar</button>
        <button class="mc-button ghost mc-btn-small" type="button">${
          med.ativo === false ? 'Retomar' : 'Pausar'
        }</button>
        <button class="mc-button ghost mc-btn-small" type="button">Excluir</button>
      </div>
    `;

    const [btnEditar, btnPausar, btnExcluir] = li.querySelectorAll('button');

    btnEditar.addEventListener('click', () => {
      editingId = med.id;
      form.nome.value = med.nome;
      form.dosagem.value = med.dosagem;
      form.unidadeDosagem.value = med.unidadeDosagem;
      form.frequenciaTipo.value = med.frequenciaTipo;
      form.frequenciaHoras.value = med.frequenciaHoras || '';
      form.frequenciaHorarios.value = (med.frequenciaHorarios || []).join('; ');
      form.duracaoDias.value = med.duracaoDias ?? '';
      form.dataInicio.value = med.dataInicio
        ? new Date(med.dataInicio).toISOString().slice(0, 10)
        : '';
      form.estoqueAtual.value = med.estoqueAtual ?? 0;
      form.alertaEstoqueBaixo.value = med.alertaEstoqueBaixo ?? 0;
      setupFrequenciaToggle();
      showToast('Editando medicamento. Salve para aplicar as alterações.');
    });

    btnPausar.addEventListener('click', async () => {
      const novoAtivo = med.ativo === false;
      await updateMedicamento(med.id, { ativo: novoAtivo });
      showToast(novoAtivo ? 'Tratamento retomado.' : 'Tratamento pausado.');
      await renderMedicamentos();
      await renderTimeline();
    });

    btnExcluir.addEventListener('click', async () => {
      if (!confirm(`Excluir definitivamente o medicamento "${med.nome}"?`)) return;
      await deleteMedicamento(med.id);
      showToast('Medicamento excluído.');
      if (editingId === med.id) {
        editingId = null;
        form.reset();
        setupFrequenciaToggle();
      }
      await renderMedicamentos();
      await renderTimeline();
    });
    medicationsListEl.appendChild(li);
  });
}

async function renderTimeline() {
  const hoje = hojeLocal();
  const meds = (await getMedicamentosAtivos()).map(mapMedicamentoRow);
  const doses = meds.flatMap((m) => getDosesDoDia(m, hoje));

  timelineListEl.innerHTML = '';

  if (doses.length === 0) {
    const li = document.createElement('li');
    li.className = 'mc-timeline-item';
    li.innerHTML =
      '<div class="mc-timeline-main"><span class="mc-timeline-title">Nenhuma dose programada para hoje.</span><span class="mc-timeline-sub">Cadastre um medicamento para ver o mapa visual do dia.</span></div>';
    timelineListEl.appendChild(li);
    return;
  }

  doses.sort((a, b) => a.dataHoraAgendada - b.dataHoraAgendada);
  const agora = hojeLocal();

  doses.forEach((dose) => {
    const li = document.createElement('li');
    li.className = 'mc-timeline-item';

    const atrasoMs = agora.getTime() - new Date(dose.dataHoraAgendada).getTime();
    const atrasado = atrasoMs > 15 * 60 * 1000;

    li.setAttribute(
      'aria-label',
      `${dose.nomeMedicamento}, ${dose.dosagem}, às ${formatHora(dose.dataHoraAgendada)}`
    );

    li.innerHTML = `
      <span class="mc-pill-time ${atrasado ? 'mc-pill-danger' : ''}">${formatHora(
        dose.dataHoraAgendada
      )}</span>
      <div class="mc-timeline-main">
        <span class="mc-timeline-title">${dose.nomeMedicamento}</span>
        <span class="mc-timeline-sub">${dose.dosagem}</span>
      </div>
      <button class="mc-button primary" type="button" aria-label="Marcar dose de ${
        dose.nomeMedicamento
      } como tomada">Tomar</button>
    `;

    li.querySelector('button').addEventListener('click', async () => {
      const result = await markAsTaken(dose.medicamentoId, dose.dataHoraAgendada);
      if (result.medicamentoAtualizado) {
        if (
          typeof result.medicamentoAtualizado.alertaEstoqueBaixo === 'number' &&
          result.medicamentoAtualizado.estoqueAtual <= result.medicamentoAtualizado.alertaEstoqueBaixo
        ) {
          showToast(
            `Estoque baixo para ${result.medicamentoAtualizado.nome}. Restam ${result.medicamentoAtualizado.estoqueAtual}.`,
            'error'
          );
        } else {
          showToast(`Dose de ${result.medicamentoAtualizado.nome} marcada como tomada.`);
        }
      } else {
        showToast('Dose registrada.', 'info');
      }
      await renderMedicamentos();
      await renderTimeline();
    });

    timelineListEl.appendChild(li);
  });
}

async function renderHistorico() {
  if (!historyListEl) return;
  const itens = await getHistoricoRecentes(20);
  historyListEl.innerHTML = '';

  if (itens.length === 0) {
    const li = document.createElement('li');
    li.className = 'mc-list-item';
    li.innerHTML =
      '<div class="mc-list-main"><span class="mc-list-title">Nenhuma dose registrada ainda.</span><span class="mc-list-sub">Ao marcar doses como tomadas, elas aparecerão aqui.</span></div>';
    historyListEl.appendChild(li);
    return;
  }

  for (const item of itens) {
    const med = await db.medicamentos.get(item.medicamentoId);
    const nome = med?.nome || `Medicamento #${item.medicamentoId}`;
    const doseLabel = med ? `${med.dosagem} ${med.unidadeDosagem}` : '';
    const li = document.createElement('li');
    li.className = 'mc-list-item';
    const tomada = new Date(item.dataHoraTomada);
    const agendada = item.dataHoraAgendada ? new Date(item.dataHoraAgendada) : null;
    li.innerHTML = `
      <div class="mc-list-main">
        <span class="mc-list-title">${nome}</span>
        <span class="mc-list-sub">
          ${doseLabel} · tomada às ${tomada.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
          })}${
            agendada
              ? ` (agendada para ${agendada.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit'
                })})`
              : ''
          }
        </span>
      </div>
    `;
    historyListEl.appendChild(li);
  }
}

if (refreshTimelineBtn) {
  refreshTimelineBtn.addEventListener('click', () => {
    renderTimeline();
    showToast('Timeline atualizada.');
  });
}

if (alarmToggleBtn) {
  alarmToggleBtn.addEventListener('click', async () => {
    ensureAudioContext();
    if (!alarmEnabled) {
      const ok = await ensureNotificationPermission();
      if (!ok) {
        showToast('Não foi possível ativar notificações. Verifique as permissões do navegador.', 'error');
      }
      alarmEnabled = true;
      alarmToggleBtn.textContent = 'Alarmes ligados';
      startAlarmLoop();
      showToast('Alarmes ativados. O app avisará perto do horário da dose.');
    } else {
      alarmEnabled = false;
      alarmToggleBtn.textContent = 'Ativar alarmes';
      stopAlarmLoop();
      showToast('Alarmes desativados.');
    }
  });
}

if (form) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (formErrorsEl) {
      formErrorsEl.textContent = '';
      formErrorsEl.innerHTML = '';
    }

    const formData = new FormData(form);
    const frequenciaTipo = formData.get('frequenciaTipo') || 'intervalo';

    const frequenciaHorasRaw = Number(formData.get('frequenciaHoras') || 0);
    const duracaoDiasRaw = Number(formData.get('duracaoDias') || 0);
    const estoqueAtualRaw = Number(formData.get('estoqueAtual') || 0);
    const alertaEstoqueBaixoRaw = Number(formData.get('alertaEstoqueBaixo') || 0);

    const dataInicioInput = formData.get('dataInicio');
    const dataInicio = dataInicioInput
      ? new Date(`${dataInicioInput}T00:00:00`)
      : hojeLocal();

    const frequenciaHorariosInput = formData.get('frequenciaHorarios');
    const frequenciaHorarios =
      frequenciaTipo === 'horariosFixos'
        ? parseFrequenciaHorarios(frequenciaHorariosInput)
        : [];

    const erros = [];

    if (!formData.get('nome')) {
      erros.push('Informe o nome do medicamento.');
    }
    if (!formData.get('dosagem') || Number(formData.get('dosagem')) <= 0) {
      erros.push('Informe uma dosagem maior que zero.');
    }
    if (frequenciaTipo === 'intervalo' && (!frequenciaHorasRaw || frequenciaHorasRaw <= 0)) {
      erros.push('Informe um intervalo em horas maior que zero.');
    }
    if (frequenciaTipo === 'horariosFixos' && frequenciaHorarios.length === 0) {
      erros.push('Informe pelo menos um horário fixo.');
    }

    if (erros.length > 0) {
      if (formErrorsEl) {
        const ul = document.createElement('ul');
        erros.forEach((e) => {
          const li = document.createElement('li');
          li.textContent = e;
          ul.appendChild(li);
        });
        formErrorsEl.appendChild(ul);
      }
      showToast('Revise os campos destacados antes de salvar.', 'error');
      return;
    }

    const medicamentoData = {
      nome: formData.get('nome') || '',
      dosagem: Number(formData.get('dosagem') || 0),
      unidadeDosagem: formData.get('unidadeDosagem') || 'mg',
      frequenciaTipo,
      frequenciaHoras: frequenciaTipo === 'intervalo' ? frequenciaHorasRaw : 0,
      frequenciaHorarios,
      duracaoDias: duracaoDiasRaw > 0 ? duracaoDiasRaw : null,
      dataInicio,
      estoqueAtual: estoqueAtualRaw,
      alertaEstoqueBaixo: alertaEstoqueBaixoRaw
    };

    try {
      if (editingId) {
        await updateMedicamento(editingId, medicamentoData);
        showToast('Medicamento atualizado com sucesso.');
      } else {
        await addMedicamento(medicamentoData);
        showToast('Medicamento salvo com sucesso.');
      }
      editingId = null;
      form.reset();
      setupFrequenciaToggle();
      await renderMedicamentos();
      await renderTimeline();
      await renderHistorico();
    } catch (error) {
      console.error(error);
      showToast('Erro ao salvar medicamento.', 'error');
    }
  });
}

setupFrequenciaToggle();
renderMedicamentos();
renderTimeline();
renderHistorico();

// Protótipo: testes de console com os exemplos fornecidos
const medicamentoExemploIntervalo = {
  id: 1,
  nome: 'Analgésico',
  dosagem: 500,
  unidadeDosagem: 'mg',
  frequenciaTipo: 'intervalo',
  frequenciaHoras: 6,
  frequenciaHorarios: [],
  duracaoDias: 10,
  dataInicio: new Date('2023-10-26T08:00:00Z'),
  estoqueAtual: 20,
  alertaEstoqueBaixo: 3
};

const medicamentoExemploHorarioFixo = {
  id: 2,
  nome: 'Anti-hipertensivo',
  dosagem: 1,
  unidadeDosagem: 'comprimido',
  frequenciaTipo: 'horariosFixos',
  frequenciaHoras: 0,
  frequenciaHorarios: ['07:00', '19:00'],
  duracaoDias: null,
  dataInicio: new Date('2023-10-25T07:00:00Z'),
  estoqueAtual: 50,
  alertaEstoqueBaixo: 10
};

console.log('--- Testando Cálculo do Próximo Horário ---');
const dataInicioIntervalo = new Date('2023-10-27T10:00:00Z');
const proximaDoseIntervalo = calcularProximoHorario(dataInicioIntervalo, 'intervalo', { horas: 8 });
console.log(
  `Intervalo: Ref=${dataInicioIntervalo.toISOString()}, Próxima Dose=${proximaDoseIntervalo.toISOString()}`
);

const dataInicioHorarioFixo = new Date('2023-10-27T09:30:00Z');
const proximaDoseHorarioFixo = calcularProximoHorario(dataInicioHorarioFixo, 'horariosFixos', {
  horarios: ['07:00', '19:00']
});
console.log(
  `Horário Fixo: Ref=${dataInicioHorarioFixo.toISOString()}, Próxima Dose=${proximaDoseHorarioFixo.toISOString()}`
);

const dataInicioHorarioFixoDiaSeguinte = new Date('2023-10-27T20:30:00Z');
const proximaDoseHorarioFixoDiaSeguinte = calcularProximoHorario(
  dataInicioHorarioFixoDiaSeguinte,
  'horariosFixos',
  { horarios: ['07:00', '19:00'] }
);
console.log(
  `Horário Fixo (Dia Seguinte): Ref=${dataInicioHorarioFixoDiaSeguinte.toISOString()}, Próxima Dose=${proximaDoseHorarioFixoDiaSeguinte.toISOString()}`
);

console.log('\n--- Testando Doses do Dia ---');
const dataHoje = new Date('2023-10-27T12:00:00Z');
const dosesDoDiaIntervalo = getDosesDoDia(medicamentoExemploIntervalo, dataHoje);
console.log(
  `Doses de ${medicamentoExemploIntervalo.nome} para ${dataHoje.toDateString()}:`,
  dosesDoDiaIntervalo
);

const dataAntesInicio = new Date('2023-10-24T12:00:00Z');
const dosesAntesInicio = getDosesDoDia(medicamentoExemploHorarioFixo, dataAntesInicio);
console.log(
  `Doses de ${medicamentoExemploHorarioFixo.nome} para ${dataAntesInicio.toDateString()}:`,
  dosesAntesInicio
);

const dataInicioTrat = new Date('2023-10-25T07:00:00Z');
const dosesDiaInicioTrat = getDosesDoDia(medicamentoExemploHorarioFixo, dataInicioTrat);
console.log(
  `Doses de ${medicamentoExemploHorarioFixo.nome} para ${dataInicioTrat.toDateString()} (dia de início):`,
  dosesDiaInicioTrat
);

const dataEmMeioTratamento = new Date('2023-10-27T12:00:00Z');
const dosesEmMeioTratamento = getDosesDoDia(medicamentoExemploHorarioFixo, dataEmMeioTratamento);
console.log(
  `Doses de ${medicamentoExemploHorarioFixo.nome} para ${dataEmMeioTratamento.toDateString()}:`,
  dosesEmMeioTratamento
);

console.log('Banco Dexie inicializado:', db.name);


// utils.js - funções auxiliares de datas e cálculo de doses

export function calcularProximoHorario(dataReferencia, frequenciaTipo, frequencia) {
  const agora = new Date(dataReferencia);
  let proximaData = new Date(agora);

  if (frequenciaTipo === 'intervalo') {
    const intervaloMs = frequencia.horas * 60 * 60 * 1000;
    proximaData.setTime(agora.getTime() + intervaloMs);
  } else if (frequenciaTipo === 'horariosFixos') {
    const horariosDoDia = (frequencia.horarios || []).map((h) => {
      const [hora, minuto] = h.split(':').map(Number);
      const dataHora = new Date(agora);
      dataHora.setHours(hora, minuto, 0, 0);
      return dataHora;
    });

    const proximoHorarioFixo = horariosDoDia.find((h) => h.getTime() > agora.getTime());

    if (proximoHorarioFixo) {
      proximaData = proximoHorarioFixo;
    } else if (horariosDoDia.length > 0) {
      proximaData.setDate(agora.getDate() + 1);
      proximaData.setHours(horariosDoDia[0].getHours(), horariosDoDia[0].getMinutes(), 0, 0);
    }
  }

  return proximaData;
}

export function getDosesDoDia(medicamento, dataAtual) {
  const dosesAgendadas = [];
  const dataBase = new Date(dataAtual);
  dataBase.setHours(0, 0, 0, 0);

  let dataReferenciaCalculo = new Date(medicamento.dataInicio);
  dataReferenciaCalculo.setHours(0, 0, 0, 0);

  if (dataBase.getTime() < dataReferenciaCalculo.getTime()) {
    return [];
  }

  if (medicamento.frequenciaTipo === 'intervalo') {
    if (medicamento.frequenciaHoras > 0) {
      const intervaloMs = medicamento.frequenciaHoras * 60 * 60 * 1000;
      let horaAtualTratamento = new Date(medicamento.dataInicio);

      while (horaAtualTratamento.getDate() === dataAtual.getDate()) {
        if (horaAtualTratamento.getTime() >= dataBase.getTime()) {
          const dataFimTratamento = medicamento.duracaoDias
            ? new Date(medicamento.dataInicio.getTime() + medicamento.duracaoDias * 24 * 60 * 60 * 1000)
            : null;

          if (!dataFimTratamento || horaAtualTratamento.getTime() <= dataFimTratamento.getTime()) {
            dosesAgendadas.push({
              medicamentoId: medicamento.id,
              dataHoraAgendada: new Date(horaAtualTratamento),
              nomeMedicamento: medicamento.nome,
              dosagem: `${medicamento.dosagem} ${medicamento.unidadeDosagem}`,
              status: 'Pendente'
            });
          }
        }
        horaAtualTratamento.setTime(horaAtualTratamento.getTime() + intervaloMs);
        if (dosesAgendadas.length > 24) break;
      }
    }
  } else if (medicamento.frequenciaTipo === 'horariosFixos') {
    if (medicamento.frequenciaHorarios && medicamento.frequenciaHorarios.length > 0) {
      for (const horarioStr of medicamento.frequenciaHorarios) {
        const [horas, minutos] = horarioStr.split(':').map(Number);
        let dataHoraAgendada = new Date(dataBase);
        dataHoraAgendada.setHours(horas, minutos, 0, 0);

        const dataInicioTratamentoDia = new Date(medicamento.dataInicio);
        dataInicioTratamentoDia.setHours(0, 0, 0, 0);

        if (
          dataHoraAgendada.getTime() < new Date(medicamento.dataInicio).getTime() &&
          dataBase.getTime() === dataInicioTratamentoDia.getTime()
        ) {
          dataHoraAgendada.setDate(dataHoraAgendada.getDate() + 1);
        }

        const dataFimTratamento = medicamento.duracaoDias
          ? new Date(medicamento.dataInicio.getTime() + medicamento.duracaoDias * 24 * 60 * 60 * 1000)
          : null;

        if (!dataFimTratamento || dataHoraAgendada.getTime() <= dataFimTratamento.getTime()) {
          if (
            dataHoraAgendada.getDate() === dataBase.getDate() &&
            dataHoraAgendada.getMonth() === dataBase.getMonth() &&
            dataHoraAgendada.getFullYear() === dataBase.getFullYear()
          ) {
            dosesAgendadas.push({
              medicamentoId: medicamento.id,
              dataHoraAgendada: new Date(dataHoraAgendada),
              nomeMedicamento: medicamento.nome,
              dosagem: `${medicamento.dosagem} ${medicamento.unidadeDosagem}`,
              status: 'Pendente'
            });
          }
        }
      }

      dosesAgendadas.sort(
        (a, b) => a.dataHoraAgendada.getTime() - b.dataHoraAgendada.getTime()
      );
    }
  }

  return dosesAgendadas.filter((dose) => {
    const doseDate = new Date(dose.dataHoraAgendada);
    return (
      doseDate.getDate() === dataAtual.getDate() &&
      doseDate.getMonth() === dataAtual.getMonth() &&
      doseDate.getFullYear() === dataAtual.getFullYear()
    );
  });
}

export function formatHora(date) {
  return new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function hojeLocal() {
  return new Date();
}


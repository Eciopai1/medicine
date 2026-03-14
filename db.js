// db.js - configuração do Dexie / IndexedDB para o MedCycle
// Usando Dexie via import de módulo CDN

import Dexie from 'https://unpkg.com/dexie@4/dist/dexie.mjs';

export const db = new Dexie('MedCycleDatabase');

db.version(1).stores({
  medicamentos:
    '++id, nome, dosagem, unidadeDosagem, frequenciaTipo, frequenciaHoras, frequenciaHorarios, duracaoDias, dataInicio, estoqueAtual, alertaEstoqueBaixo',
  historicoDoses: '++id, medicamentoId, dataHoraTomada, dataHoraAgendada, confirmada'
});

// v2: adiciona campo "ativo" para pausar/retomar tratamentos
db.version(2).stores({
  medicamentos:
    '++id, nome, dosagem, unidadeDosagem, frequenciaTipo, frequenciaHoras, frequenciaHorarios, duracaoDias, dataInicio, estoqueAtual, alertaEstoqueBaixo, ativo',
  historicoDoses: '++id, medicamentoId, dataHoraTomada, dataHoraAgendada, confirmada'
});

export async function addMedicamento(medicamentoData) {
  return db.medicamentos.add({
    ativo: true,
    ...medicamentoData
  });
}

export async function getMedicamentos() {
  return db.medicamentos.toArray();
}

export async function getMedicamentosAtivos() {
  return db.medicamentos.where('ativo').notEqual(false).toArray();
}

export async function updateMedicamento(id, data) {
  return db.medicamentos.update(id, data);
}

export async function deleteMedicamento(id) {
  await db.medicamentos.delete(id);
}

export async function markAsTaken(medicamentoId, dataHoraAgendada) {
  await db.historicoDoses.add({
    medicamentoId,
    dataHoraTomada: new Date(),
    dataHoraAgendada,
    confirmada: true
  });

  const medicamento = await db.medicamentos.get(medicamentoId);
  if (medicamento) {
    const novoEstoque = (medicamento.estoqueAtual || 0) - 1;
    await db.medicamentos.update(medicamentoId, { estoqueAtual: novoEstoque });
    return { medicamentoAtualizado: { ...medicamento, estoqueAtual: novoEstoque } };
  }

  return { medicamentoAtualizado: null };
}

export async function getHistoricoRecentes(limit = 20) {
  return db.historicoDoses.orderBy('dataHoraTomada').reverse().limit(limit).toArray();
}


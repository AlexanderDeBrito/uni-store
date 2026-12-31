/** Substitui o `after` do Next: a tarefa só roda quando o teste mandar. */
let tarefas: (() => Promise<void>)[] = []

export function after(tarefa: () => Promise<void>) {
  tarefas.push(tarefa)
}

export async function rodarTarefas() {
  const agora = tarefas
  tarefas = []
  for (const tarefa of agora) await tarefa()
}

export function esquecerTarefas() {
  tarefas = []
}

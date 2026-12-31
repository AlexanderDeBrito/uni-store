import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  SEM_PERMISSAO,
  TROCA_PENDENTE,
  exigir,
  exigirNaAction,
} from "@/lib/auth"
import { db } from "@/lib/db"
import { PERMISSOES, pode, type Permissao } from "@/lib/permissoes"
import { registrarAjuste } from "@/server/estoque"
import { salvarEvento } from "@/server/eventos"
import { criarPedido } from "@/server/pedidos-producao"
import { salvarSetor } from "@/server/setores"
import { criarVenda, editarVenda, excluirVenda } from "@/server/vendas"
import { criarModelo, criarProduto, criarUsuario } from "./helpers/fabricas"
import { RAIZ } from "./helpers/migrations"
import { comoUsuario, semSessao } from "./helpers/sessao"

// Mesma função, com espião: mostra qual permissão cada action exigiu.
vi.mock("@/lib/auth", async (original) => {
  const real = await original<typeof import("@/lib/auth")>()
  return { ...real, exigirNaAction: vi.fn(real.exigirNaAction) }
})

const SRC = path.join(RAIZ, "src")
const PARA_LOGIN = { name: "RedirectDeTeste", url: "/login" }

// Só para quem está com a senha provisória pendente (ver minha-senha.test.ts).
type SemPermissao = "PUBLICA" | "TROCA_PENDENTE"

/** Toda server action do sistema. Action nova sem linha aqui reprova o teste. */
const ACTIONS: Record<string, Record<string, Permissao | SemPermissao>> = {
  "app/login/actions.ts": { login: "PUBLICA" },
  "app/(admin)/actions.ts": { logout: "PUBLICA" },
  "server/clientes.ts": { buscarClientePorCpf: "vendas.criar" },
  "server/congregacoes.ts": { salvarCongregacao: "organizacao.gerenciar" },
  "server/estoque.ts": {
    registrarEntrada: "estoque.movimentar",
    registrarAjuste: "estoque.movimentar",
  },
  "server/eventos.ts": {
    salvarEvento: "eventos.gerenciar",
    configurarLinkReserva: "eventos.gerenciar",
    duplicarEvento: "eventos.gerenciar",
  },
  "server/minha-senha.ts": {
    alterarMinhaSenha: "dashboard.ver",
    trocarSenhaProvisoria: "TROCA_PENDENTE",
  },
  "server/modelos.ts": {
    salvarModelo: "produtos.gerenciar",
    excluirModelo: "produtos.gerenciar",
  },
  "server/onboarding.ts": { encerrarOnboarding: "dashboard.ver" },
  "server/pedidos-producao.ts": {
    criarPedido: "producao.gerenciar",
    confirmarRecebimento: "producao.gerenciar",
    iniciarProducao: "producao.gerenciar",
    cancelarPedido: "producao.gerenciar",
    encerrarComFalta: "producao.gerenciar",
  },
  "server/produtos.ts": {
    criarProduto: "produtos.gerenciar",
    atualizarProduto: "produtos.gerenciar",
    adicionarVariacao: "produtos.gerenciar",
    excluirProduto: "produtos.gerenciar",
  },
  "server/reservas.ts": {
    criarReserva: "PUBLICA",
    editarReserva: "reservas.gerenciar",
    confirmarRetirada: "reservas.operar",
    marcarInadimplente: "reservas.operar",
    cancelarReserva: "reservas.gerenciar",
  },
  "server/setores.ts": { salvarSetor: "organizacao.gerenciar" },
  "server/pedido-lider.ts": {
    prepararLogin: "PUBLICA",
    entrarComGoogle: "PUBLICA",
    entrarComoLiderDeTeste: "PUBLICA",
    sairDoPedido: "PUBLICA",
    enviarPedido: "PUBLICA",
  },
  "server/solicitacoes.ts": {
    aprovarSolicitacao: "solicitacoes.gerenciar",
    marcarPronta: "solicitacoes.gerenciar",
    cancelarSolicitacao: "solicitacoes.gerenciar",
    encerrarSemVenda: "solicitacoes.gerenciar",
    reenviarEmail: "solicitacoes.gerenciar",
    excluirSolicitacao: "solicitacoes.gerenciar",
    gerarPedidoDeSolicitacoes: "solicitacoes.gerenciar",
    atenderSolicitacaoComVenda: "solicitacoes.entregar",
  },
  "server/upload.ts": { prepararUpload: "produtos.gerenciar" },
  "server/usuarios.ts": {
    criarUsuario: "usuarios.gerenciar",
    editarUsuario: "usuarios.gerenciar",
    revogarAcesso: "usuarios.gerenciar",
    reativarAcesso: "usuarios.gerenciar",
    redefinirSenha: "usuarios.gerenciar",
    buscarHistorico: "usuarios.gerenciar",
  },
  "server/vendas.ts": {
    criarVenda: "vendas.criar",
    editarVenda: "vendas.editar",
    excluirVenda: "vendas.excluir",
  },
}

const PAGINAS: Record<string, Permissao> = {
  "configuracoes/page.tsx": "usuarios.gerenciar",
  "configuracoes/usuarios/page.tsx": "usuarios.gerenciar",
  "congregacoes/page.tsx": "organizacao.ver",
  "dashboard/page.tsx": "dashboard.ver",
  "estoque/movimentacoes/page.tsx": "estoque.ver",
  "estoque/page.tsx": "estoque.ver",
  "eventos/page.tsx": "eventos.ver",
  "layout.tsx": "dashboard.ver",
  "minha-senha/page.tsx": "dashboard.ver",
  "pedidos/page.tsx": "producao.ver",
  "produtos/modelos/page.tsx": "produtos.gerenciar",
  "produtos/page.tsx": "produtos.ver",
  "reservas/page.tsx": "reservas.ver",
  "setores/page.tsx": "organizacao.ver",
  "solicitacoes/page.tsx": "solicitacoes.ver",
  "vendas/[id]/editar/page.tsx": "vendas.editar",
  "vendas/nova/page.tsx": "vendas.criar",
  "vendas/page.tsx": "vendas.ver",
}

const listar = (pasta: string) =>
  readdirSync(pasta, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll("\\", "/"))
    .sort()

type Action = (...args: unknown[]) => Promise<unknown>

async function carregar(modulo: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ path.join(SRC, modulo))
}

const protegidas = Object.entries(ACTIONS).flatMap(([modulo, acoes]) =>
  Object.entries(acoes)
    .filter(
      (a): a is [string, Permissao] =>
        a[1] !== "PUBLICA" && a[1] !== "TROCA_PENDENTE"
    )
    .map(([nome, permissao]) => ({ modulo, nome, permissao }))
)

describe("inventário", () => {
  const comDiretiva = listar(SRC)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({ f, texto: readFileSync(path.join(SRC, f), "utf8") }))
    .filter(({ texto }) => /^\s*["']use server["']/m.test(texto))

  it("todo módulo 'use server' está no mapa, com a diretiva no topo", () => {
    expect(comDiretiva.map(({ f }) => f).sort()).toEqual(
      Object.keys(ACTIONS).sort()
    )
    for (const { f, texto } of comDiretiva) {
      expect(texto, f).toMatch(/^["']use server["']/)
    }
  })

  it.each(Object.keys(ACTIONS))("%s: toda função exportada está no mapa", async (m) => {
    const modulo = await carregar(m)
    expect(Object.keys(modulo).sort()).toEqual(Object.keys(ACTIONS[m]).sort())
  })

  it("toda página interna exige a permissão certa antes de qualquer leitura", () => {
    const pasta = path.join(SRC, "app/(admin)")
    const arquivos = listar(pasta).filter((f) => /(^|\/)(page|layout)\.tsx$/.test(f))
    expect(arquivos).toEqual(Object.keys(PAGINAS).sort())

    for (const f of arquivos) {
      const corpo = readFileSync(path.join(pasta, f), "utf8").split(
        "export default async function"
      )[1]
      const guarda = corpo.indexOf(`await exigir("${PAGINAS[f]}")`)
      expect(guarda, f).toBeGreaterThan(0)
      const primeiraLeitura = corpo.search(/\bdb\.|await (?!exigir)/)
      if (primeiraLeitura >= 0) expect(guarda, f).toBeLessThan(primeiraLeitura)
    }
  })
})

describe("cada action", () => {
  /** Argumentos quaisquer: quem é barrado não pode chegar a olhar para eles. */
  const chamar = async (modulo: string, nome: string) =>
    ((await carregar(modulo))[nome] as Action)("TESTE", new FormData(), [])

  it("sem sessão vai para /login", async () => {
    for (const { modulo, nome } of protegidas) {
      await expect(chamar(modulo, nome), nome).rejects.toMatchObject(PARA_LOGIN)
    }
  })

  it.each(protegidas)("$nome exige $permissao", async ({ modulo, nome, permissao }) => {
    comoUsuario(await criarUsuario({ papel: "OPERADOR" }))
    // Liberada, a action roda com argumentos inválidos e pode falhar; só
    // interessa se foi a permissão que barrou.
    const resultado = await chamar(modulo, nome).catch((e: unknown) => e)

    expect(vi.mocked(exigirNaAction).mock.calls).toEqual([[permissao]])
    const barrada = { ok: false, message: SEM_PERMISSAO }
    if (pode("OPERADOR", permissao)) expect(resultado).not.toEqual(barrada)
    else expect(resultado).toEqual(barrada)
  })
})

describe("com a senha provisória pendente", () => {
  beforeEach(async () => {
    const admin = await criarUsuario({ papel: "ADMIN", deveTrocarSenha: true })
    comoUsuario(admin)
  })

  it("toda página interna leva a /trocar-senha", async () => {
    for (const permissao of PERMISSOES) {
      await expect(exigir(permissao), permissao).rejects.toMatchObject({
        url: "/trocar-senha",
      })
    }
  })

  it("nenhuma action de negócio roda, nem para ADMIN", async () => {
    for (const { modulo, nome } of protegidas) {
      const action = (await carregar(modulo))[nome] as Action
      const recusa = { ok: false, message: TROCA_PENDENTE }
      const resultado = await action("TESTE", new FormData(), [])
      // A busca de cliente não tem mensagem de erro: recusada, devolve null.
      expect(resultado, nome).toEqual(
        nome === "buscarClientePorCpf" ? null : recusa
      )
      expect(vi.mocked(exigirNaAction).mock.settledResults.at(-1), nome).toEqual({
        type: "fulfilled",
        value: recusa,
      })
    }
  })
})

describe("OPERADOR", () => {
  let admin: Awaited<ReturnType<typeof criarUsuario>>
  let operador: Awaited<ReturnType<typeof criarUsuario>>
  let variacaoId: string

  beforeEach(async () => {
    admin = await criarUsuario({ papel: "ADMIN" })
    operador = await criarUsuario({ papel: "OPERADOR" })
    const produto = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    variacaoId = produto.variacoes[0].id
  })

  const venda = () => ({
    nome: "TESTE Cliente",
    formaPagamento: "PIX" as const,
    itens: [{ variacaoId, quantidade: 2 }],
  })
  const formulario = (campos: Record<string, string>) => {
    const dados = new FormData()
    for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
    return dados
  }
  const estado = async () => ({
    vendas: await db.venda.findMany({ include: { itens: true } }),
    variacoes: await db.variacao.findMany(),
    movimentacoes: await db.movimentacaoEstoque.count(),
    eventos: await db.evento.count(),
    pedidos: await db.pedidoProducao.count(),
    setores: await db.setor.count(),
  })

  it("registra venda", async () => {
    comoUsuario(operador)
    const res = await criarVenda(venda())
    expect(res.ok).toBe(true)
    expect(
      await db.venda.findUniqueOrThrow({ where: { id: res.vendaId } })
    ).toMatchObject({ usuarioId: operador.id, total: 10000 })
  })

  it("não executa ação de ADMIN, e o ADMIN executa com os mesmos dados", async () => {
    comoUsuario(admin)
    const { vendaId } = await criarVenda(venda())
    if (!vendaId) throw new Error("a venda de preparação falhou")
    const modelo = await criarModelo()
    const inicial = { ok: false }

    const ajuste = {
      variacaoId,
      tipo: "AJUSTE_ENTRADA",
      quantidade: "3",
      observacao: "TESTE",
    }
    const evento = { nome: "TESTE Evento", dataInicio: "2030-01-15" }
    const pedido = {
      identificacao: "TESTE Lote",
      dataPedido: "2030-01-01",
      dataPrevisaoEntrega: "2030-01-10",
      precoPorPeca: "20,00",
      itens: JSON.stringify([
        { modeloId: modelo.id, cor: "Preta", tamanho: "M", quantidadePedida: 1 },
      ]),
    }
    const setor = { nome: "TESTE Setor", ativo: "on" }

    const acoes: [string, () => Promise<{ ok: boolean; message?: string }>][] = [
      ["editar venda", () => editarVenda(vendaId, venda())],
      ["excluir venda", () => excluirVenda(vendaId)],
      ["ajustar estoque", () => registrarAjuste(inicial, formulario(ajuste))],
      ["salvar evento", () => salvarEvento(inicial, formulario(evento))],
      ["criar pedido", () => criarPedido(inicial, formulario(pedido))],
      ["salvar setor", () => salvarSetor(inicial, formulario(setor))],
    ]

    for (const [nome, executar] of acoes) {
      const antes = await estado()

      comoUsuario(operador)
      expect(await executar(), nome).toEqual({ ok: false, message: SEM_PERMISSAO })
      expect(await estado(), nome).toEqual(antes)

      // Prova que os dados eram válidos: só a permissão barrava.
      comoUsuario(admin)
      expect(await executar(), nome).toMatchObject({ ok: true })
      expect(await estado(), nome).not.toEqual(antes)
    }
  })

  it("em página de ADMIN volta ao painel; no painel entra", async () => {
    comoUsuario(operador)
    await expect(exigir("producao.ver")).rejects.toMatchObject({
      url: "/dashboard",
    })
    expect(await exigir("dashboard.ver")).toMatchObject({ id: operador.id })

    semSessao()
    await expect(exigir("dashboard.ver")).rejects.toMatchObject(PARA_LOGIN)
  })
})

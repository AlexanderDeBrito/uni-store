import type { PapelUsuario } from "@prisma/client"
import { pode, type Permissao } from "@/lib/permissoes"

/** Link que reabre o onboarding, para quem já concluiu ou pulou. */
export const REABRIR_ONBOARDING = "/dashboard?onboarding=1"

export type PassoOnboarding = {
  rota: string
  /** Valores de data-tour, do preferido ao reserva. Vazio: só o cartão, no centro. */
  alvos: string[]
  titulo: string
  texto: string
}

type Definicao = PassoOnboarding & {
  permissao: Permissao
  /** Sem isto, o passo vale para todo papel que tem a permissão. */
  so?: PapelUsuario
}

const PASSOS: Definicao[] = [
  {
    rota: "/dashboard",
    permissao: "dashboard.ver",
    alvos: [],
    titulo: "Bem-vindo à UNI STORE",
    texto:
      "Em poucos minutos você conhece as partes principais. É só um passeio: nada muda nos dados da loja.",
  },
  {
    rota: "/dashboard",
    permissao: "dashboard.ver",
    alvos: ["menu", "menu-celular"],
    titulo: "Tudo começa no menu",
    texto: "É por aqui que você vai para qualquer parte do sistema.",
  },
  {
    rota: "/dashboard",
    permissao: "dashboard.ver",
    alvos: ["resumo"],
    titulo: "O resumo da loja",
    texto:
      "Quanto entrou hoje, na semana e no mês, e quantas peças há no estoque.",
  },
  {
    rota: "/setores",
    permissao: "organizacao.gerenciar",
    alvos: ["cabecalho"],
    titulo: "Setores e congregações",
    texto:
      "Comece cadastrando os setores e depois as congregações de cada um. Eles aparecem na venda, na reserva e no pedido do líder.",
  },
  {
    rota: "/produtos",
    permissao: "produtos.gerenciar",
    alvos: ["acao", "cabecalho"],
    titulo: "Cadastre os produtos",
    texto:
      "Aqui você informa preço, cores, tamanhos e quantidades. O que informar já entra no estoque.",
  },
  {
    rota: "/produtos",
    permissao: "produtos.ver",
    so: "OPERADOR",
    alvos: ["cabecalho"],
    titulo: "Consulte os produtos",
    texto:
      "Veja o preço, as cores, os tamanhos e quantas peças há de cada produto.",
  },
  {
    rota: "/estoque",
    permissao: "estoque.movimentar",
    alvos: ["acao", "cabecalho"],
    titulo: "Cuide do estoque",
    texto:
      "Registre a entrada de peças, corrija a contagem com um ajuste e veja no histórico quem mexeu em quê.",
  },
  {
    rota: "/vendas/nova",
    permissao: "vendas.criar",
    alvos: ["venda-produtos", "cabecalho"],
    titulo: "Registre uma venda",
    texto:
      "Escolha o produto, a cor e o tamanho, e depois a forma de pagamento. Ao confirmar, as peças saem do estoque na hora.",
  },
  {
    rota: "/pedidos",
    permissao: "producao.gerenciar",
    alvos: ["cabecalho"],
    titulo: "Encomende à fábrica",
    texto:
      "Registre o que mandou produzir. Quando chegar, confira a contagem: só as peças boas entram no estoque.",
  },
  {
    rota: "/eventos",
    permissao: "eventos.gerenciar",
    alvos: ["acao", "cabecalho"],
    titulo: "Crie os eventos",
    texto:
      "Cada evento tem dois links: um para reservar peças que já existem e outro para o líder pedir o que será produzido.",
  },
  {
    rota: "/solicitacoes",
    permissao: "solicitacoes.gerenciar",
    alvos: ["resumo", "cabecalho"],
    titulo: "Pedidos dos líderes",
    texto:
      "Os pedidos feitos pelo link chegam aqui. Você aprova, marca como pronto e registra a entrega.",
  },
  {
    rota: "/solicitacoes",
    permissao: "solicitacoes.entregar",
    so: "OPERADOR",
    alvos: ["resumo", "cabecalho"],
    titulo: "Entregue os pedidos",
    texto:
      "Os pedidos dos líderes aparecem aqui. Quando um estiver pronto, é nesta tela que você registra a entrega.",
  },
  {
    rota: "/reservas",
    permissao: "reservas.operar",
    alvos: ["resumo", "cabecalho"],
    titulo: "Reservas para retirar",
    texto:
      "São peças já separadas para quem reservou. Quando a pessoa vier buscar, confirme a retirada e o pagamento.",
  },
  {
    rota: "/configuracoes",
    permissao: "usuarios.gerenciar",
    alvos: ["card-usuarios"],
    titulo: "Convide a equipe",
    texto:
      "Crie o acesso de cada pessoa e escolha se ela é administradora ou operadora.",
  },
  {
    rota: "/configuracoes",
    permissao: "usuarios.gerenciar",
    alvos: ["card-onboarding"],
    titulo: "Pronto, é isso!",
    texto: "Quando quiser rever este passo a passo, clique aqui em Onboarding.",
  },
  {
    rota: "/dashboard",
    permissao: "dashboard.ver",
    so: "OPERADOR",
    alvos: ["usuario", "menu-celular"],
    titulo: "Pronto, é isso!",
    texto:
      "Para rever este passo a passo, toque no seu nome, no fim do menu, e escolha Onboarding.",
  },
]

/** Passos do papel, já sem as telas que ele não abre. Roda no servidor. */
export function montarOnboarding(papel: PapelUsuario): PassoOnboarding[] {
  return PASSOS.filter(
    (p) => pode(papel, p.permissao) && (!p.so || p.so === papel)
  ).map(({ rota, alvos, titulo, texto }) => ({ rota, alvos, titulo, texto }))
}
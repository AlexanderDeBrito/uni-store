import {
  AlertTriangle,
  ClipboardList,
  FileText,
  PackageCheck,
  Plus,
} from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { storageConfigurado } from "@/lib/storage"
import { formatarBRL } from "@/lib/money"
import { STATUS_PEDIDO } from "@/lib/constantes"
import { consultarPedidos, type PedidoDaTela } from "@/lib/pedidos-consulta"
import { pode } from "@/lib/permissoes"
import { Button } from "@/components/ui/button"
import { EstadoVazio } from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { ModeloDialog } from "../produtos/modelos/modelo-dialog"
import {
  CancelarPedidoButton,
  EncerrarComFaltaButton,
  IniciarProducaoButton,
} from "./acoes-pedido"
import { PedidoDialog } from "./pedido-dialog"
import { RecebimentoDialog } from "./recebimento-dialog"

export const metadata = { title: "Pedidos de produção — UNI STORE" }

function PilulaStatus({ status }: { status: PedidoDaTela["status"] }) {
  const estilo =
    status === "RECEBIDO"
      ? "bg-neutral-900 text-white"
      : status === "CANCELADO"
        ? "bg-muted text-texto-tenue line-through"
        : "border border-linha bg-superficie-2 text-texto-medio"
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${estilo}`}>
      {STATUS_PEDIDO[status]}
    </span>
  )
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string | number }) {
  return (
    <div className="min-w-0 break-words">
      <p className="eyebrow mb-0.5">{rotulo}</p>
      <p className="text-sm font-semibold">{valor}</p>
    </div>
  )
}

/** "R$ 20,00", ou a faixa quando os itens têm preços diferentes. */
function faixaDePreco(precos: number[]): string {
  const menor = Math.min(...precos)
  const maior = Math.max(...precos)
  return menor === maior
    ? formatarBRL(menor)
    : `${formatarBRL(menor)} a ${formatarBRL(maior)}`
}

function Historico({ pedido: p }: { pedido: PedidoDaTela }) {
  if (p.recebimentos.length === 0 && p.semContagem <= 0) return null
  return (
    <details className="mt-4 border-t border-linha-suave pt-4">
      <summary className="cursor-pointer text-sm font-medium text-texto-medio">
        Histórico de recebimentos ({p.recebimentos.length})
      </summary>
      <ul className="mt-3 space-y-3">
        {p.recebimentos.map((r) => (
          <li key={r.id} className="rounded-xl border border-linha p-3 text-sm">
            <p className="font-medium text-texto-forte">
              {r.data}{" "}
              <span className="font-normal text-texto-fraco">
                por {r.responsavel}
              </span>
            </p>
            <ul className="mt-1.5 space-y-1 text-texto-medio">
              {r.itens.map((i) => (
                <li key={i.id}>
                  {i.descricao}: <strong>{i.boa}</strong> boa
                  {i.boa === 1 ? "" : "s"}
                  {i.avariada > 0 && (
                    <span className="text-destructive">
                      {" "}
                      · {i.avariada} avariada{i.avariada === 1 ? "" : "s"} (
                      {i.motivoAvaria})
                    </span>
                  )}
                  {i.sobra > 0 && ` · ${i.sobra} a mais do que o pedido`}
                </li>
              ))}
            </ul>
            {r.observacao && (
              <p className="mt-1.5 text-texto-fraco">{r.observacao}</p>
            )}
          </li>
        ))}
        {p.semContagem > 0 && (
          <li className="text-sm text-texto-fraco">
            {p.semContagem} peça(s) recebida(s) antes de existir a contagem por
            recebimento; veja em Estoque, no histórico.
          </li>
        )}
      </ul>
    </details>
  )
}

export default async function PedidosPage() {
  const { papel } = await exigir("producao.ver")
  const podeGerenciar = pode(papel, "producao.gerenciar")

  const [pedidos, modelos, eventos] = await Promise.all([
    consultarPedidos(papel),
    db.modelo.findMany({
      where: { ativo: true },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
    db.evento.findMany({
      where: { status: { in: ["PLANEJADO", "ATIVO"] } },
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
  ])

  const uploadDisponivel = storageConfigurado()
  const atrasados = pedidos.filter((p) => p.atrasado).length
  const semModelo = modelos.length === 0

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Produção"
        titulo="Pedidos de produção"
        subtitulo="Encomendas à fábrica — do pedido ao recebimento no estoque"
        acao={
          podeGerenciar &&
          !semModelo && (
            <PedidoDialog
              modelos={modelos}
              eventos={eventos}
              uploadDisponivel={uploadDisponivel}
              trigger={
                <Button className="rounded-xl">
                  <Plus className="size-4" /> Novo pedido
                </Button>
              }
            />
          )
        }
      />

      {podeGerenciar && semModelo && pedidos.length > 0 && (
        <div className="card-surface mb-6 flex flex-wrap items-center gap-3 p-4">
          <AlertTriangle className="size-5 shrink-0 text-texto-fraco" />
          <p className="min-w-0 flex-1 basis-60 text-sm text-texto-medio">
            <span className="font-semibold text-texto-forte">
              Falta um modelo ativo.
            </span>{" "}
            O pedido é feito por modelo de peça: cadastre o primeiro para
            registrar a encomenda.
          </p>
          <ModeloDialog
            uploadDisponivel={uploadDisponivel}
            trigger={
              <Button className="rounded-xl">
                <Plus className="size-4" /> Cadastrar modelo
              </Button>
            }
          />
        </div>
      )}

      {atrasados > 0 && (
        <div className="card-surface mb-6 flex items-center gap-3 border-destructive/30 bg-destructive/5 p-4">
          <AlertTriangle className="size-5 shrink-0 text-destructive" />
          <p className="text-sm">
            <span className="font-semibold text-destructive">
              {atrasados} pedido{atrasados === 1 ? "" : "s"} passou da data
              prevista
            </span>{" "}
            <span className="text-texto-fraco">e ainda falta receber peças.</span>
          </p>
        </div>
      )}

      {pedidos.length === 0 ? (
        <EstadoVazio
          icone={ClipboardList}
          titulo="Nenhum pedido de produção"
          texto={
            semModelo
              ? "O pedido é feito por modelo de peça: cadastre o modelo primeiro."
              : "Registre a encomenda à fábrica para acompanhar até o recebimento."
          }
          acao={
            podeGerenciar &&
            (semModelo ? (
              <ModeloDialog
                uploadDisponivel={uploadDisponivel}
                trigger={
                  <Button variant="outline" className="rounded-xl">
                    Cadastrar modelo
                  </Button>
                }
              />
            ) : (
              <PedidoDialog
                modelos={modelos}
                eventos={eventos}
                uploadDisponivel={uploadDisponivel}
                trigger={
                  <Button variant="outline" className="rounded-xl">
                    Registrar pedido
                  </Button>
                }
              />
            ))
          }
        />
      ) : (
        <div className="space-y-4">
          {pedidos.map((p) => (
            <div
              key={p.id}
              id={p.id}
              className="card-surface scroll-mt-20 p-5 target:ring-2 target:ring-ring"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-texto-forte">
                      {p.identificacao}
                    </h2>
                    <PilulaStatus status={p.status} />
                    {p.atrasado && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive">
                        <AlertTriangle className="size-3" /> Em atraso
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-texto-fraco">
                    {p.fornecedor && `${p.fornecedor} · `}
                    Pedido em {p.dataPedido} · Previsto para{" "}
                    <span
                      className={
                        p.atrasado ? "font-semibold text-destructive" : ""
                      }
                    >
                      {p.dataPrevisao}
                    </span>
                    {p.evento && ` · ${p.evento}`}
                    {p.criadoPor && ` · Criado por ${p.criadoPor}`}
                  </p>
                  {p.observacoes && (
                    <p className="mt-1 text-sm text-texto-fraco">
                      {p.observacoes}
                    </p>
                  )}
                  {p.encerradoEm && (
                    <p className="mt-1 text-sm text-texto-medio">
                      {STATUS_PEDIDO[p.status]} em {p.encerradoEm}
                      {p.encerradoPor && ` por ${p.encerradoPor}`}
                      {p.motivoEncerramento && ` — ${p.motivoEncerramento}`}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {p.arteUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      nativeButton={false}
                      render={
                        <a
                          href={p.arteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      <FileText className="size-4" /> Arte
                    </Button>
                  )}
                  {podeGerenciar && p.podeCancelar && (
                    <CancelarPedidoButton
                      pedidoId={p.id}
                      identificacao={p.identificacao}
                    />
                  )}
                  {podeGerenciar && p.podeIniciar && (
                    <IniciarProducaoButton pedidoId={p.id} />
                  )}
                  {podeGerenciar && p.podeEncerrar && (
                    <EncerrarComFaltaButton
                      pedidoId={p.id}
                      identificacao={p.identificacao}
                      faltam={p.faltam}
                    />
                  )}
                  {podeGerenciar && p.podeReceber && (
                    <RecebimentoDialog
                      pedido={{
                        id: p.id,
                        identificacao: p.identificacao,
                        itens: p.itens,
                        recebimentos: p.recebimentos.length,
                      }}
                      trigger={
                        <Button size="sm" className="rounded-xl">
                          <PackageCheck className="size-4" /> Receber peças
                        </Button>
                      }
                    />
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {p.itens.map((i) => (
                  <span
                    key={i.id}
                    className="rounded-lg bg-muted px-2.5 py-1 text-xs text-texto-medio"
                  >
                    {i.descricao} ·{" "}
                    <strong>
                      {i.recebida > 0 ? `${i.recebida}/${i.pedida}` : i.pedida}
                    </strong>{" "}
                    un.
                    {i.preco !== undefined && ` · ${formatarBRL(i.preco)}`}
                  </span>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-linha-suave pt-4 sm:grid-cols-4">
                <Dado
                  rotulo="Peças"
                  valor={
                    p.recebidas > 0 ? `${p.recebidas} de ${p.pedidas}` : p.pedidas
                  }
                />
                {p.recebimentos.length > 0 && (
                  <Dado
                    rotulo="Falta / avariadas"
                    valor={`${p.faltam} / ${p.avariadas}`}
                  />
                )}
                {p.valorTotal !== undefined && (
                  <>
                    <Dado
                      rotulo="Preço/peça"
                      valor={faixaDePreco(p.itens.map((i) => i.preco ?? 0))}
                    />
                    <Dado rotulo="Valor total" valor={formatarBRL(p.valorTotal)} />
                  </>
                )}
                <Dado
                  rotulo="Último recebimento"
                  valor={p.ultimoRecebimento ?? "—"}
                />
              </div>

              <Historico pedido={p} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import { GET, PUT } from "@/app/api/arquivos/[...caminho]/route"
import { criarUploadAssinado } from "@/lib/storage"

const pasta = mkdtempSync(path.join(tmpdir(), "unistore-arquivos-"))
const BYTES = new Uint8Array([137, 80, 78, 71])

beforeAll(() => {
  vi.stubEnv("STORAGE_DIR", pasta)
  vi.stubEnv("AUTH_SECRET", "TESTE-segredo-que-nao-existe-fora-daqui")
})
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(pasta, { recursive: true, force: true })
})

const ctx = (url: string) => ({
  params: Promise.resolve({
    caminho: new URL(url, "http://localhost").pathname
      .replace("/api/arquivos/", "")
      .split("/")
      .map(decodeURIComponent),
  }),
})
const enviar = async (url: string) =>
  (
    await PUT(
      new Request(new URL(url, "http://localhost"), { method: "PUT", body: BYTES }),
      ctx(url)
    )
  ).status
const baixar = (url: string) =>
  GET(new Request(new URL(url, "http://localhost")), ctx(url))

it("a assinatura só vale para aquele arquivo, tipo e prazo, uma vez", async () => {
  const { signedUrl, publicUrl } = await criarUploadAssinado(
    "arte.png",
    "image/png",
    "produtos"
  )
  expect(await enviar(publicUrl)).toBe(403)
  expect(await enviar(signedUrl.replace("arte.png", "outra.png"))).toBe(403)
  expect(await enviar(signedUrl.replace("image%2Fpng", "application%2Fpdf"))).toBe(403)
  expect(await enviar(signedUrl.replace(/expira=\d+/, "expira=4102444800000"))).toBe(403)
  expect((await baixar(publicUrl)).status).toBe(404)

  expect(await enviar(signedUrl)).toBe(200)
  expect(await enviar(signedUrl)).toBe(409)
  const resposta = await baixar(publicUrl)
  expect(resposta.headers.get("content-type")).toBe("image/png")
  expect(new Uint8Array(await resposta.arrayBuffer())).toEqual(BYTES)
})

it.each(["%2e%2e/%2e%2e/package.json", "produtos/..%2f..%2fpackage.json", "produtos"])(
  "não sai da pasta de arquivos: %s",
  async (caminho) => {
    expect((await baixar(`/api/arquivos/${caminho}`)).status).toBe(404)
  }
)

it("recusa tipo que o navegador executaria e pasta de fora", async () => {
  for (const [nome, tipo, destino] of [
    ["x.html", "text/html", "produtos"],
    ["x.svg", "image/svg+xml", "produtos"],
    ["x.png", "image/png", "../fora"],
  ]) {
    await expect(criarUploadAssinado(nome, tipo, destino)).rejects.toThrow()
  }
})

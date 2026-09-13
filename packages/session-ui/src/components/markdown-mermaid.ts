import DOMPurify from "dompurify"
import type { Mermaid } from "mermaid"

const sanitizeConfig = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true },
  ADD_TAGS: ["foreignObject", "style"],
  FORBID_TAGS: ["script"],
  FORBID_CONTENTS: ["script"],
}

function sanitize(svg: string) {
  if (!DOMPurify.isSupported) return ""
  return DOMPurify.sanitize(svg, sanitizeConfig)
}

type Diagram = {
  source: string
  generation: number
  promise: Promise<string>
}

const diagrams = new WeakMap<Element, Diagram>()
const observer = new WeakMap<Element, MutationObserver>()

let theme: "light" | "dark" | undefined
let mermaid: Promise<Mermaid> | undefined
let sequence = 0
let pending = Promise.resolve()

function currentTheme() {
  if (typeof document === "undefined") return "light"
  return document.documentElement.dataset.colorScheme === "dark" ? "dark" : "light"
}

function configure(api: Mermaid) {
  theme = currentTheme()
  api.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: theme === "dark" ? "dark" : "default",
    htmlLabels: false,
  })
}

function load() {
  if (!mermaid)
    mermaid = import("mermaid").then((module) => {
      configure(module.default)
      return module.default
    })
  return mermaid
}

function ensureTheme(api: Mermaid) {
  if (theme === currentTheme()) return
  configure(api)
}

function render(source: string) {
  const task = pending.then(async () => {
    const api = await load()
    ensureTheme(api)
    return api
      .render(`mermaid-${++sequence}`, source)
      .then((result) => sanitize(result.svg))
      .catch(() => "")
  })
  pending = task.then(
    () => undefined,
    () => undefined,
  )
  return task
}

async function mount(host: Element) {
  const target = host.querySelector("[data-mermaid-target]")
  if (!(target instanceof HTMLElement)) return
  const diagram = diagrams.get(host)
  if (!diagram) return
  const { generation } = diagram
  const result = await diagram.promise.catch(() => "")
  if (diagrams.get(host)?.generation !== generation) return
  if (!result) {
    target.remove()
    setState(host, "error")
    return
  }
  target.innerHTML = result
  setState(host, "rendered")
}

function setState(host: Element, state: "pending" | "rendered" | "error") {
  if (host instanceof HTMLElement) host.dataset.mermaidState = state
}

function observe(host: Element) {
  if (observer.has(host)) return
  if (typeof MutationObserver === "undefined") return
  const instance = new MutationObserver(() => {
    if (currentTheme() === theme) return
    const diagram = diagrams.get(host)
    if (!diagram) return
    diagrams.set(host, { ...diagram, generation: diagram.generation + 1, promise: render(diagram.source) })
    void mount(host)
  })
  instance.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] })
  observer.set(host, instance)
}

function isMermaidCode(host: Element) {
  if (!host.querySelector("[data-mermaid-target]")) return false
  const code = host.querySelector("code")
  return !!code?.className.includes("language-mermaid")
}

function hosts(root: Element) {
  const selector = '[data-component="markdown-code"]'
  const candidates = root.matches(selector) ? [root] : Array.from(root.querySelectorAll(selector))
  return candidates.filter(isMermaidCode)
}

export function markMermaid(root: Element) {
  for (const host of hosts(root)) {
    const source = host.querySelector("code")?.textContent ?? ""
    const existing = diagrams.get(host)
    if (existing?.source === source) continue
    const generation = (existing?.generation ?? 0) + 1
    diagrams.set(host, { source, generation, promise: render(source) })
    setState(host, "pending")
    observe(host)
    void mount(host)
  }
}

export function disposeMermaid(root: Element) {
  observer.get(root)?.disconnect()
  observer.delete(root)
  diagrams.delete(root)
}

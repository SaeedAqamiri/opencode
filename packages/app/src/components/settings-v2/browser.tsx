import { type Component, Show, createSignal } from "solid-js"
import { ButtonV2 } from "@opencode-ai/ui/v2/button-v2"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import { useServerSDK } from "@/context/server-sdk"
import { authTokenFromCredentials } from "@/utils/server"
import { showToast } from "@/utils/toast"
import { SettingsListV2 } from "./parts/list"
import { SettingsRowV2 } from "./parts/row"

type Action = "show" | "hide" | "toggle" | "status"

export const SettingsBrowserV2: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const [busy, setBusy] = createSignal<Action>()
  const [output, setOutput] = createSignal("")

  const run = async (action: Action) => {
    if (busy()) return
    setBusy(action)
    try {
      const server = sdk().server.http
      const headers: Record<string, string> = { "Content-Type": "application/json" }
      if (server.password) {
        headers.Authorization = `Basic ${authTokenFromCredentials({
          username: server.username,
          password: server.password,
        })}`
      }

      const request = platform.fetch ?? fetch
      const response = await request(new URL("/browser/visibility", server.url), {
        method: "POST",
        headers,
        body: JSON.stringify({ action }),
      })
      const data: unknown = await response.json()
      const text =
        typeof data === "object" && data !== null && "output" in data && typeof data.output === "string"
          ? data.output
          : typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : ""
      setOutput(text)
      if (!response.ok) throw new Error(text || `HTTP ${response.status}`)
      showToast({
        variant: "success",
        title: language.t("settings.browser.toast.done"),
        description: text,
      })
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("settings.browser.toast.failed"),
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div class="settings-v2-section">
      <h3 class="settings-v2-section-title">{language.t("settings.browser.section.title")}</h3>
      <SettingsListV2>
        <SettingsRowV2
          title={language.t("settings.browser.row.visibility.title")}
          description={language.t("settings.browser.row.visibility.description")}
        >
          <div class="flex items-center gap-2">
            <ButtonV2 size="normal" variant="neutral" disabled={!!busy()} onClick={() => void run("show")}>
              {language.t("settings.browser.action.show")}
            </ButtonV2>
            <ButtonV2 size="normal" variant="neutral" disabled={!!busy()} onClick={() => void run("hide")}>
              {language.t("settings.browser.action.hide")}
            </ButtonV2>
            <ButtonV2 size="normal" variant="neutral" disabled={!!busy()} onClick={() => void run("toggle")}>
              {language.t("settings.browser.action.toggle")}
            </ButtonV2>
          </div>
        </SettingsRowV2>
        <SettingsRowV2
          title={language.t("settings.browser.row.status.title")}
          description={language.t("settings.browser.row.status.description")}
        >
          <ButtonV2 size="normal" variant="outline" disabled={!!busy()} onClick={() => void run("status")}>
            {language.t("settings.browser.action.status")}
          </ButtonV2>
        </SettingsRowV2>
        <Show when={output()}>
          <div class="py-3">
            <div class="text-12-regular text-text-weak mb-1">{language.t("settings.browser.output.title")}</div>
            <pre class="whitespace-pre-wrap break-words text-12-regular text-text-base font-mono">{output()}</pre>
          </div>
        </Show>
      </SettingsListV2>
    </div>
  )
}

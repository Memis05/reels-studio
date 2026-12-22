export type UpdateState = {
  version: string
  configured: boolean
  auto: boolean
  manual: boolean
}
export type WindowState = { maximized: boolean; fullscreen: boolean }
declare global {
  interface Window {
    studioDesktop?: {
      graphics(): Promise<{ compositing: string; decoding: string; canvas: string }>
      folder(): Promise<string>
      window(action: 'state' | 'minimize' | 'maximize' | 'close'): Promise<WindowState>
      framing(listener: (state: WindowState) => void): () => void
      updates(
        action: 'status' | 'check' | 'toggle' | 'manual' | 'cancel',
      ): Promise<UpdateState>
      subscribe(listener: (action: string) => void): () => void
      state(dirty: boolean): void
      recover():Promise<string|null>
      snapshot(draft:string|null):Promise<void>
    }
  }
}
export const desktop = window.studioDesktop
export const recoveryKey = 'studio-recovery-v1'

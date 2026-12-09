export const cloudEnabled = import.meta.env.VITE_CLOUD_STORAGE_ENABLED === 'true' // Aktiverar molnlagring
export const pagedHistory = import.meta.env.VITE_CLOUD_HARDENING_ENABLED === 'true'
export const CLOUD_CHANGED = 'studyloop-cloud-changed'
export const notifyCloudChange = (userId: string) => { if (cloudEnabled) window.dispatchEvent(new CustomEvent(CLOUD_CHANGED, {detail: userId})) }
export type CloudFiles = { upload: (id: string, file: File) => Promise<void>; download: (id: string) => Promise<File | undefined>; remove: (id: string) => Promise<void>; flush: () => Promise<void>; canRead?: (id:string)=>boolean;loadMessages?:(id:string,older?:boolean)=>Promise<boolean> }
const connections = new Map<string, CloudFiles>()
export const connectCloudFiles = (id: string, files: CloudFiles) => { connections.set(id, files); return () => { if (connections.get(id) === files) connections.delete(id) } }
export const cloudFiles = (id: string) => connections.get(id)
export type CloudVisualFiles = { readVisual: (id: string) => Promise<import('./storage').PdfVisualIndex | undefined>; writeVisual: (id: string, value: import('./storage').PdfVisualIndex) => Promise<void> }
const visualConnections = new Map<string,CloudVisualFiles>()
export const connectCloudVisuals = (id:string,files:CloudVisualFiles) => {visualConnections.set(id,files);return()=>{if(visualConnections.get(id)===files)visualConnections.delete(id)}}
export const cloudVisuals = (id:string) => visualConnections.get(id)

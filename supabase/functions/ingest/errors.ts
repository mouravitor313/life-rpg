/** Gravados em `estudos_extractions.error_code`; o texto de cada um fica no módulo `estudos`. */
export type ErrorCode =
  | 'file_missing'
  | 'too_large'
  | 'pdf_too_large'
  | 'pdf_invalid'
  | 'pdf_password'
  | 'link_blocked'
  | 'link_unreachable'
  | 'link_timeout'
  | 'link_status'
  | 'link_type'
  | 'internal'

/** Falha com motivo conhecido. Nunca leva título, link ou texto do material, porque o código vai para o log. */
export class IngestError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode) {
    super(code)
    this.code = code
  }
}

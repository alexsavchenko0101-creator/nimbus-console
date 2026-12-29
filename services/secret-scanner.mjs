const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i;
const KNOWN_TOKEN = /\b(?:sk-ant-[a-z0-9_-]{20,}|github_pat_[a-z0-9_]{20,}|gh[pousr]_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[a-z0-9-]{20,}|ya29\.[a-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|sk_(?:live|test)_[a-zA-Z0-9]{16,})/i;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/-]{20,}={0,2}/i;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const SECRET_ASSIGNMENT = /\b(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|api[_-]?key|client[_-]?secret|aws[_-]?secret[_-]?access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|private[_-]?key|signing[_-]?key|secret|password|authorization|cookie|session[_-]?token)\b[\s"'`]*[:=]\s*[\s"'`]*(?:Bearer\s+)?([A-Za-z0-9._~+/-]{12,}={0,2})/i;
const DATABASE_URL_CREDENTIALS = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:/\s]+:[^@\s/]{6,}@/i;
const PLACEHOLDER_VALUE = /^(?:your(?:[-_ ](?:api[-_ ]?)?(?:key|token|secret|password)(?:[-_ ]here)?)?|example(?:[-_ ](?:key|token|secret|password|value|here))?|placeholder|replace[-_ ]?me|change[-_ ]?me|todo|sample|<[^>]*>|\$\{[^}]+\})$/i;
const ENV_REFERENCE = /^(?:process\.env(?:\.[A-Z_$][A-Z0-9_$]*|\[[^\]]+\])?|env\.[A-Z_$][A-Z0-9_$]*|os\.environ(?:\.get\([^)]*\))?)$/i;

/** Detect common credential formats before file or command output reaches a model. */
export function containsProjectSecret(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  const assignment = value.match(SECRET_ASSIGNMENT);
  const assignedValue = assignment?.[1] || '';
  const placeholder = PLACEHOLDER_VALUE.test(assignedValue) || ENV_REFERENCE.test(assignedValue);
  return PRIVATE_KEY.test(value) || KNOWN_TOKEN.test(value) || BEARER_TOKEN.test(value) || JWT.test(value) || DATABASE_URL_CREDENTIALS.test(value) || Boolean(assignment && !placeholder);
}

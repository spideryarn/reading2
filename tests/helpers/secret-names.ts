/**
 * Environment variables that hold a credential, by name or because the value is a URL
 * with one in it, for the tests' own scrubbing (scrub-secrets.ts). A copy of the rule in the control plane's
 * `scripts/subagent-cli.ts`, whose comment says why each word is in the list it is
 * in. tests/secret-names-agree.test.ts holds the two together while they share a repo.
 */
const SECRET_WORD = /SECRET|PASSWORD|PASSWD|CREDENTIAL|APIKEY|JWT|BEARER|_PWD$|KUBECONFIG|NETRC/i;
const SECRET_SEGMENT = /(^|_)(KEY|TOKEN|AUTH|COOKIE|PRIVATE|DSN|SIGNATURE)(_|$)/i;
/** Names and shapes that carry credentials inside an otherwise ordinary-looking value. */
const SECRET_URL_NAME = /(^|_)(DATABASE|DB|REDIS|MONGO(DB)?|AMQP|POSTGRES(QL)?|PG|MYSQL|CLICKHOUSE)_(\w+_)?URL(_|$)|_URI$|_PROXY$/i;
/** Whatever the variable is called: a URL with a password, a web address with a user, or a password in the query. */
const SECRET_URL_VALUE = /[a-z][a-z0-9+.-]{0,30}:\/\/[^\s/?#@]*:[^\s]*@|https?:\/\/[^\s/?#@]+@|:\/\/\S*[?&](password|passwd|pwd|token|access_token|api_?key)=/i;

export function isSecretName(name: string): boolean {
  return SECRET_WORD.test(name) || SECRET_SEGMENT.test(name) || SECRET_URL_NAME.test(name);
}

/** The whole rule: the name says it holds a credential, or the value is a URL with one in it. */
export function holdsSecret(name: string, value: string): boolean {
  return isSecretName(name) || SECRET_URL_VALUE.test(value);
}

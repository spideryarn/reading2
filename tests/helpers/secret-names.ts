/**
 * Environment variables whose *names* say they hold a credential, for the tests'
 * own scrubbing (scrub-secrets.ts). A copy of `isSecretName` in the control plane's
 * `scripts/subagent-cli.ts`, whose comment says why each word is in the list it is
 * in. tests/secret-names-agree.test.ts holds the two together while they share a repo.
 */
const SECRET_WORD = /SECRET|PASSWORD|PASSWD|CREDENTIAL|APIKEY|JWT|BEARER|_PWD$|KUBECONFIG|NETRC/i;
const SECRET_SEGMENT = /(^|_)(KEY|TOKEN|AUTH|COOKIE|PRIVATE|DSN|SIGNATURE)(_|$)/i;
/** Names and shapes that carry credentials inside an otherwise ordinary-looking value. */
const SECRET_VALUE_SHAPE = /^(DATABASE|REDIS|MONGO|AMQP|POSTGRES|MYSQL|CLICKHOUSE)_URL$|_URI$|_PROXY$/i;

export function isSecretName(name: string): boolean {
  return SECRET_WORD.test(name) || SECRET_SEGMENT.test(name) || SECRET_VALUE_SHAPE.test(name);
}

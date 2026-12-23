import { RetryLater } from './backend';

const TEXT: Record<string, string> = {
  invalid_credentials: 'E-mail nebo heslo nesedí.',
  email_not_confirmed: 'Nejdřív potvrď registraci odkazem v e-mailu.',
  user_already_exists: 'Tenhle e-mail už účet má. Zkus se přihlásit.',
  weak_password: 'Heslo je moc slabé. Použij aspoň 8 znaků.',
  same_password: 'Nové heslo musí být jiné než to staré.',
  signup_disabled: 'Registrace jsou vypnuté. Povol je v nastavení Supabase.',
  over_email_send_rate_limit: 'Moc e-mailů za krátkou dobu. Zkus to za chvíli.',
  email_address_invalid: 'E-mailová adresa není platná.',
  invalid_code: 'Tenhle kód neplatí. Zkontroluj ho, nebo si nech poslat nový.',
  own_code: 'To je tvůj vlastní kód. Pošli ho parťákovi.',
  already_paired: 'Už jsi ve dvojici, ve které jsou data. Nejde ji opustit.',
  freeze_too_old: 'Tak daleko zpátky freeze podle pravidel dvojice nejde.',
  freeze_too_far: 'Freeze jde naplánovat nejvýš půl roku dopředu.',
};
export function errorText(e: unknown): string {
  if (e instanceof RetryLater) return 'Nejde se spojit se serverem. Zkontroluj připojení.';
  const { message = '', code = '' } = (e ?? {}) as { message?: string; code?: string };
  return TEXT[code] ?? Object.entries(TEXT).find(([k]) => message.includes(k))?.[1] ?? `Něco se nepovedlo (${message || 'neznámá chyba'}).`;
}

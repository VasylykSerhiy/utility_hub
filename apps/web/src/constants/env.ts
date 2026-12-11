export const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV || 'prod';

export const ENV_LABEL = APP_ENV === 'prod' ? null : APP_ENV.toUpperCase();

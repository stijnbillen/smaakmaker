import { checkFacebookUrl } from '../../supabase/functions/_shared/facebookLink';
import { supabase } from './supabase';

export type LinkTextResult =
  | { status: 'ok'; text: string }
  | { status: 'notFacebook' }
  | { status: 'tooMany' }
  | { status: 'fetchFailed' }
  | { status: 'error'; error: unknown; httpStatus: number | undefined };

/**
 * R-038: the text of the Facebook page behind a link, fetched by the import-link Edge Function (the browser may
 * not ask Facebook itself). The host check here only saves a round trip; the function checks again.
 */
export async function fetchLinkText(link: string): Promise<LinkTextResult> {
  const url = checkFacebookUrl(link);
  if (!url) return { status: 'notFacebook' };
  const { data, error, response } = await supabase.functions.invoke('import-link', { body: { url: url.href } });
  if (error) {
    const httpStatus = response?.status;
    if (httpStatus === 400) return { status: 'notFacebook' };
    if (httpStatus === 429) return { status: 'tooMany' };
    return { status: 'error', error, httpStatus };
  }
  if (data && typeof data.text === 'string' && data.text !== '') return { status: 'ok', text: data.text };
  if (data?.error === 'tooMany') return { status: 'tooMany' };
  return { status: 'fetchFailed' };
}

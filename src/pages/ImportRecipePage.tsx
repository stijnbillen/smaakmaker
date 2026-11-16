import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useConnection } from '../components/ConnectionProvider';
import { t, useLanguage, type TextKey } from '../i18n/t';
import { importRecipe, ORIGINAL_TEXT_MAX } from '../lib/importRecipe';
import { fetchLinkText } from '../lib/importLink';
import { newSaveSession } from '../lib/recipes';

const KEY = 'recipe-import';

// Problems of the text field.
type Problem = 'textEmpty' | 'textTooLong' | 'tooLarge' | 'noIngredients' | 'failed' | 'fetchFailed';
const PROBLEM_TEXT: Record<Problem, TextKey> = {
  textEmpty: 'import.textEmpty',
  textTooLong: 'import.textTooLong',
  tooLarge: 'size.textTooLarge',
  noIngredients: 'import.noIngredients',
  failed: 'import.failed',
  fetchFailed: 'import.fetchFailed',
};

// Problems of the link field.
type LinkProblem = 'notFacebook' | 'tooMany';
const LINK_PROBLEM_TEXT: Record<LinkProblem, TextKey> = {
  notFacebook: 'import.linkNotFacebook',
  tooMany: 'import.tooManyAttempts',
};

/** Paste the text of a recipe, or give a Facebook link; it is read with fixed rules and saved at once (R-037, R-038). */
export function ImportRecipePage() {
  useLanguage();
  const navigate = useNavigate();
  const { report, resolve } = useConnection();
  const base = useId();
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [linkProblem, setLinkProblem] = useState<LinkProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // One recipe id per screen, so "try again" after a lost answer finds the row it may already have saved.
  const session = useRef(newSaveSession());
  const mounted = useRef(true);
  const busyRef = useRef(false);
  // Retry must use what is in the fields now.
  const latest = useRef({ link, text });
  latest.current = { link, text };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      resolve(KEY);
    };
  }, [resolve]);

  const run = async (): Promise<void> => {
    if (busyRef.current) return;
    const linkNow = latest.current.link;
    let pasted = latest.current.text;
    setLinkProblem(null);
    if (pasted.trim() === '') {
      // Only a link: R-038 reads the page behind it. Without a link there is nothing to import.
      if (linkNow.trim() === '') {
        setProblem('textEmpty');
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setFetching(true);
      setProblem(null);
      const got = await fetchLinkText(linkNow.trim());
      busyRef.current = false;
      if (!mounted.current) return;
      setBusy(false);
      setFetching(false);
      if (got.status === 'notFacebook' || got.status === 'tooMany') {
        setLinkProblem(got.status);
        return;
      }
      if (got.status === 'fetchFailed') {
        setProblem('fetchFailed');
        textRef.current?.focus();
        return;
      }
      if (got.status === 'error') {
        if (!report(KEY, got.error, got.httpStatus, () => void run())) setProblem('failed');
        return;
      }
      // Shown in the text field, and kept in `latest` so a retry does not fetch a second time.
      pasted = got.text;
      latest.current.text = got.text;
      setText(got.text);
    }
    if ([...pasted].length > ORIGINAL_TEXT_MAX) {
      setProblem('textTooLong');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setProblem(null);
    const res = await importRecipe(pasted, linkNow, session.current);
    busyRef.current = false;
    if (!mounted.current) return;
    setBusy(false);
    switch (res.status) {
      case 'ok':
        resolve(KEY);
        // replace: the back button must not return to a screen whose text was already imported.
        navigate(`/recept/${res.id}`, { replace: true, state: { notice: 'imported' } });
        return;
      case 'error':
        if (!report(KEY, res.error, res.httpStatus, () => void run())) setProblem('failed');
        return;
      case 'tooLong':
        setProblem('textTooLong');
        return;
      case 'tooLarge':
        setProblem('tooLarge');
        return;
      case 'noIngredients':
        setProblem('noIngredients');
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const messageId = `${base}-text-error`;
  const linkMessageId = `${base}-link-error`;
  return (
    <main className="page">
      <h1>{t('import.title')}</h1>
      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={`${base}-link`}>{t('import.link')}</label>
          <input
            id={`${base}-link`}
            type="text"
            inputMode="url"
            autoComplete="off"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            aria-invalid={linkProblem ? true : undefined}
            aria-describedby={linkProblem ? linkMessageId : undefined}
          />
          {linkProblem && (
            <p id={linkMessageId} role="alert" className="field-error">
              {t(LINK_PROBLEM_TEXT[linkProblem])}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${base}-text`}>{t('import.text')}</label>
          {/* No maxlength: a pasted text must never be cut silently; the message says it is too long. */}
          <textarea
            id={`${base}-text`}
            ref={textRef}
            className="import-text"
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={fetching}
            aria-invalid={problem && problem !== 'failed' ? true : undefined}
            aria-describedby={problem ? messageId : undefined}
          />
          {problem && (
            <p id={messageId} role="alert" className="field-error">
              {t(PROBLEM_TEXT[problem])}
            </p>
          )}
        </div>
        <button type="submit" disabled={busy}>
          {fetching ? t('import.fetching') : t('import.submit')}
        </button>
      </form>
      <Link to="/nieuw" className="button-link button-link--quiet">
        {t('form.cancel')}
      </Link>
    </main>
  );
}

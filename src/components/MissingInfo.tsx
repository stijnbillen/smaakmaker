import { Link } from 'react-router-dom';
import { t, useLanguage } from '../i18n/t';

interface MissingInfoProps {
  /** The "not filled in yet" text. */
  text: string;
  /** Where "Aanvullen" leads; left out when the user may not edit (the button is a shortcut, the database decides). */
  editTo?: string;
}

/** One "not filled in yet" line with, for the author, a button to the edit form (R-039). */
export function MissingInfo({ text, editTo }: MissingInfoProps) {
  useLanguage();
  return (
    <p className="missing-info">
      <span className="missing-info-text">{text}</span>
      {editTo && (
        <Link to={editTo} className="button-link button-link--quiet missing-info-action">
          {t('recipe.complete')}
        </Link>
      )}
    </p>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AuthorLine } from '../components/AuthorLine';
import { useAuth } from '../components/AuthProvider';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FavoriteButton } from '../components/FavoriteButton';
import { MissingInfo } from '../components/MissingInfo';
import { RecipePhotoPlaceholder } from '../components/RecipePhotoPlaceholder';
import { RecipeTabs } from '../components/RecipeTabs';
import { ReviewSection } from '../components/ReviewSection';
import { ServingsStepper } from '../components/ServingsStepper';
import { WeekMenuButton } from '../components/WeekMenuButton';
import { useConnection } from '../components/ConnectionProvider';
import { t, useLanguage } from '../i18n/t';
import { canDelete, canEdit } from '../lib/permissions';
import { formatDuration } from '../lib/format';
import { ingredientLine, sourceLink } from '../lib/recipe';
import { parseRecipeTab, type RecipeTab } from '../lib/recipeTab';
import { signedUrls } from '../lib/photos';
import { convertTemperatures } from '../lib/temperature';
import { useTemperatureUnit } from '../lib/temperatureUnit';
import { deleteRecipe, fetchFamily } from '../lib/recipes';
import { useRecipe } from '../lib/useRecipe';
import { useStoredNames } from '../lib/useStoredNames';
import { familyView, variantSourceLine, type FamilyMember } from '../lib/variant';

const DELETE_KEY = 'recipe-delete';
const FAMILY_KEY = 'recipe-family';

export function RecipeDetailPage() {
  const lang = useLanguage();
  const storedName = useStoredNames().shown;
  const { id = '' } = useParams();
  const navigate = useNavigate();
  // Set by the import screen: the recipe was read from text and its ingredients need a check (R-037).
  // Kept in local state and cleared from the history entry, so a reload does not show it again.
  const location = useLocation();
  const [imported] = useState(() => (location.state as { notice?: string } | null)?.notice === 'imported');
  useEffect(() => {
    if (location.state) navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);
  const [showOriginal, setShowOriginal] = useState(false);
  const { session, isAdmin } = useAuth();
  const { report, resolve } = useConnection();
  const state = useRecipe(id, 'recipe-detail');
  const [chosenState, setChosenState] = useState<{ id: string; value: number } | null>(null);
  const chosen = chosenState;
  const setChosen = (value: number) => setChosenState({ id: state.status === 'ready' ? state.recipe.id : id, value });
  // Review count for the tab label, tied to the recipe id like `chosenState`; the loaded recipe gives the start value.
  const [countState, setCountState] = useState<{ id: string; value: number } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // An unknown value is not rewritten in the URL; the page just shows the first tab.
  const tab = parseRecipeTab(searchParams.get('tab'));
  const selectTab = (next: RecipeTab) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const deletingRef = useRef(false);
  const mounted = useRef(true);

  // Display-only conversion; the recipe itself (edit, variant, size limit) keeps the author's text.
  const unit = useTemperatureUnit();
  const shown = useMemo(
    () =>
      state.status === 'ready'
        ? {
            steps: state.recipe.steps.map((s) => convertTemperatures(s, unit)),
            note: state.recipe.note ? convertTemperatures(state.recipe.note, unit) : state.recipe.note,
          }
        : null,
    [state, unit],
  );

  // Signed URLs for the photos (the bucket is private); the page itself does not wait for them.
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map());
  const readyRecipe = state.status === 'ready' ? state.recipe : null;
  useEffect(() => {
    if (!readyRecipe || readyRecipe.photos.length === 0) return;
    let active = true;
    void signedUrls(readyRecipe.photos.map((p) => p.path)).then((urls) => {
      if (active) setPhotoUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [readyRecipe]);

  // The whole family in one query per loaded recipe; the page itself does not wait for it.
  const [family, setFamily] = useState<FamilyMember[] | null>(null);
  const familyId = readyRecipe?.familyId;
  const readyId = readyRecipe?.id;
  useEffect(() => {
    setFamily(null);
    if (!familyId) return;
    let active = true;
    const load = async () => {
      const res = await fetchFamily(familyId);
      if (!active) return;
      if (res.error) {
        // Connection trouble: the banner with a retry; what is on the page stays.
        report(FAMILY_KEY, res.error, res.status, () => void load());
        return;
      }
      resolve(FAMILY_KEY);
      setFamily(res.members);
    };
    void load();
    return () => {
      active = false;
      resolve(FAMILY_KEY);
    };
  }, [familyId, readyId, report, resolve]);

  // A left page must not stay registered as a retry action: retrying would delete behind the user's back.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      resolve(DELETE_KEY);
    };
  }, [resolve]);

  const remove = useCallback(async () => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setDeleteFailed(false);
    const { error, status } = await deleteRecipe(id);
    deletingRef.current = false;
    if (!mounted.current) return;
    setDeleting(false);
    if (error) {
      // 0 rows counts as failed too (row-level security refuses silently).
      setDeleteFailed(!report(DELETE_KEY, error, status, () => void remove()));
      return;
    }
    resolve(DELETE_KEY);
    navigate('/', { replace: true });
  }, [id, report, resolve, navigate]);

  if (state.status === 'loading') {
    return (
      <main className="page">
        <p role="status" className="list-state list-state--loading">
          <span className="spinner" aria-hidden="true" />
          {t('recipe.loading')}
        </p>
      </main>
    );
  }
  if (state.status !== 'ready') {
    return (
      <main className="page">
        <p>{state.status === 'notFound' ? t('recipe.notFound') : t('recipe.loadFailed')}</p>
        <Link to="/" className="button-link button-link--quiet">
          {t('recipe.backToList')}
        </Link>
      </main>
    );
  }

  const { recipe } = state;
  const item = { authorId: recipe.authorId };
  const userId = session?.user.id ?? null;
  // Buttons are convenience; the row-level rules in the database decide.
  const mayEdit = canEdit(item, { userId });
  const mayDelete = canDelete(item, { userId, isAdmin });
  // "Aanvullen" goes only to the author (an admin may delete, not edit).
  const editTo = mayEdit ? `/recept/${recipe.id}/bewerken` : undefined;
  // Temporary choice, tied to the recipe id: another recipe or a reload starts at its stored servings.
  const link = sourceLink(recipe.source);
  const stored = recipe.servings;
  const desired = stored !== null && chosen?.id === recipe.id ? chosen.value : (stored ?? 1);

  const sourceLine = variantSourceLine(recipe.variantOf, recipe.familyId, recipe.id, recipe.sourceTitle);
  const reviewCount = countState?.id === recipe.id ? countState.value : recipe.reviewCount;
  const view = family ? familyView(family, recipe.id) : null;

  return (
    <main className="page">
      {imported && (
        <p role="status" className="import-notice">
          {t('import.saved')}
        </p>
      )}
      {sourceLine === 'bron' && recipe.variantOf && (
        <p className="variant-source">
          <span>{t('variant.of')}</span> <Link to={`/recept/${recipe.variantOf}`}>{recipe.sourceTitle}</Link>
        </p>
      )}
      {sourceLine === 'verwijderd' && <p className="variant-source">{t('variant.ofDeleted')}</p>}
      <div className="recipe-heading">
        <h1>{recipe.title}</h1>
        {/* Every signed-in user may mark a favourite, also on their own recipe. */}
        <FavoriteButton recipeId={recipe.id} initial={recipe.isFavorite} />
      </div>
      <div className="week-menu-action">
        <WeekMenuButton recipeId={recipe.id} initial={recipe.inWeekMenu} />
      </div>
      {recipe.photos.length === 0 && (
        <div className="photo-missing">
          <RecipePhotoPlaceholder />
          <MissingInfo text={t('photos.none')} editTo={editTo} />
        </div>
      )}
      {recipe.photos.length > 0 && (
        // The strip scrolls sideways by itself; the page never does. Order is the one the author chose.
        <ul className="photo-strip" data-testid="recipe-photos">
          {recipe.photos.map((photo, i) => {
            const src = photoUrls.get(photo.path);
            return (
              <li key={photo.path}>
                {src && (
                  <img
                    src={src}
                    alt={t('photos.alt')
                      .replace('{n}', String(i + 1))
                      .replace('{title}', recipe.title)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AuthorLine name={recipe.authorName} date={recipe.createdAt} />
      {/* Each time on its own: a filled-in one shows (also 0 min), an empty one says so (R-039). */}
      <dl className="recipe-times-list">
        <div>
          <dt>{t('time.prep')}</dt>
          <dd>
            {recipe.prepMinutes !== null ? (
              formatDuration(recipe.prepMinutes)
            ) : (
              <MissingInfo text={t('time.prepMissing')} editTo={editTo} />
            )}
          </dd>
        </div>
        <div>
          <dt>{t('time.total')}</dt>
          <dd>
            {recipe.totalMinutes !== null ? (
              formatDuration(recipe.totalMinutes)
            ) : (
              <MissingInfo text={t('time.totalMissing')} editTo={editTo} />
            )}
          </dd>
        </div>
      </dl>
      {recipe.source && (
        <dl className="recipe-source">
          <dt>{t('recipe.source')}</dt>
          <dd data-testid="recipe-source">
            {link ? (
              <a href={link} target="_blank" rel="noopener noreferrer">
                {link}
                <span className="visually-hidden"> ({t('recipe.sourceNewTab')})</span>
              </a>
            ) : (
              recipe.source
            )}
          </dd>
        </dl>
      )}
      {stored !== null && (
        <div className="recipe-servings">
          <ServingsStepper value={desired} onChange={setChosen} />
          {desired !== stored && <p className="servings-note">{t('servings.original').replace('{n}', String(stored))}</p>}
        </div>
      )}

      <RecipeTabs
        selected={tab}
        onSelect={selectTab}
        ariaLabel={t('recipe.tabs')}
        labels={{
          ingredienten: t('recipe.ingredients'),
          bereiding: t('recipe.steps'),
          reviews: t('recipe.tabReviews').replace('{n}', String(reviewCount)),
        }}
        panels={{
          ingredienten: (
            <ul className="ingredient-list">
              {recipe.ingredients.map((ing, i) => {
                // The names come from the items (current, in the interface language); the stored text is the fallback.
                const item = ing.ingredient_id ? recipe.catalog?.get(ing.ingredient_id) : undefined;
                const unitItem = ing.unit_id ? recipe.catalog?.get(ing.unit_id) : undefined;
                const [from, to] = stored === null ? [1, 1] : [stored, desired];
                return <li key={i}>{ingredientLine(ing, from, to, item, lang, unitItem)}</li>;
              })}
            </ul>
          ),
          bereiding:
            recipe.steps.length > 0 ? (
              <ol className="step-list">
                {(shown?.steps ?? recipe.steps).map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            ) : (
              <MissingInfo text={t('recipe.stepsMissing')} editTo={editTo} />
            ),
          reviews: (
            <ReviewSection
              recipeId={recipe.id}
              showHeading={false}
              onCountChange={(value) => setCountState({ id: recipe.id, value })}
            />
          ),
        }}
      />

      {recipe.dishTags.length > 0 && (
        <section className="recipe-section">
          <h2>{t('tags.dish')}</h2>
          <ul className="equipment-tags" data-testid="recipe-dish-tags">
            {recipe.dishTags.map((name) => (
              <li key={name}>{storedName('dish', name)}</li>
            ))}
          </ul>
        </section>
      )}

      {recipe.traitTags.length > 0 && (
        <section className="recipe-section">
          <h2>{t('tags.trait')}</h2>
          <ul className="equipment-tags" data-testid="recipe-trait-tags">
            {recipe.traitTags.map((name) => (
              <li key={name}>{storedName('trait', name)}</li>
            ))}
          </ul>
        </section>
      )}

      {recipe.equipment.length > 0 && (
        <section className="recipe-section">
          <h2>{t('recipe.equipment')}</h2>
          <ul className="equipment-tags" data-testid="recipe-equipment">
            {recipe.equipment.map((name) => (
              <li key={name}>{storedName('equipment', name)}</li>
            ))}
          </ul>
        </section>
      )}

      {recipe.note && (
        <section className="recipe-section">
          <h2>{t('recipe.note')}</h2>
          {/* Plain text only: React escapes it, line breaks come from CSS. */}
          <p className="recipe-note" data-testid="recipe-note">
            {shown?.note ?? recipe.note}
          </p>
        </section>
      )}

      {recipe.originalText && (
        <section className="recipe-section">
          <button type="button" className="button-quiet" aria-expanded={showOriginal} onClick={() => setShowOriginal((v) => !v)}>
            {t('recipe.originalText')}
          </button>
          {/* Plain text only: React escapes it, the line ends come from CSS. Read-only by being no field. */}
          {showOriginal && <p className="recipe-original">{recipe.originalText}</p>}
        </section>
      )}

      {view && view.direct.length > 0 && (
        <section className="recipe-section">
          <h2>{t('variant.list')}</h2>
          <ul className="variant-list">
            {view.direct.map((m) => (
              <li key={m.id}>
                <Link to={`/recept/${m.id}`}>{m.title}</Link>
                {m.author?.display_name && <span className="variant-author">{m.author.display_name}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {view && view.n >= 2 && (
        <details className="variant-family">
          <summary>{t('variant.family').replace('{n}', String(view.n))}</summary>
          <ul className="variant-list">
            {view.all.map((m) => (
              <li key={m.id}>
                {m.id === recipe.id ? (
                  <span>{m.title}</span>
                ) : (
                  <Link to={`/recept/${m.id}`}>{m.title}</Link>
                )}
                <span className="variant-author">{m.id === recipe.id ? t('variant.current') : (m.author?.display_name ?? '')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {deleteFailed && (
        <p role="alert" className="field-error">
          {t('recipe.deleteFailed')}
        </p>
      )}
      <div className="recipe-actions">
          {/* Every signed-in user may make a variant, also of another's recipe. */}
          <Link to={`/recept/${recipe.id}/variant`} className="button-link">
            {t('variant.make')}
          </Link>
          {mayEdit && (
            <Link to={`/recept/${recipe.id}/bewerken`} className="button-link">
              {t('recipe.edit')}
            </Link>
          )}
          {mayDelete && (
            <button type="button" className="button-quiet" disabled={deleting} onClick={() => setConfirming(true)}>
              {t('recipe.delete')}
            </button>
          )}
      </div>
      {confirming && (
        <ConfirmDialog
          question={t('recipe.deleteQuestion')}
          confirmLabel={t('recipe.deleteConfirm')}
          cancelLabel={t('form.cancel')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void remove();
          }}
        />
      )}
    </main>
  );
}

import type { Language } from '../i18n/language';
import { displayName } from './catalog';
import type { CatalogKind } from './catalogAdminLogic';
import { supabase } from './supabase';
import type { UnitMeasure } from './unitMeasure';

export interface AdminCatalogRow {
  id: string;
  nameNl: string | null;
  nameFr: string | null;
  nameEn: string | null;
  synonyms: string[];
  /** Number of different recipes that use the item. */
  useCount: number;
  /** The name or synonym that matched the search term; null without a term. */
  matched: string | null;
  /** Units only (R-033); null for ingredients. */
  measure: UnitMeasure | null;
  factor: number | null;
}

export interface AdminResult<T> {
  data: T | null;
  error: { code?: string; details?: string | null; message?: string } | null;
  status: number;
}

interface RawRow {
  id: string;
  name_nl: string | null;
  name_fr: string | null;
  name_en: string | null;
  synonyms: string[];
  use_count: number;
  matched: string | null;
  measure: UnitMeasure | null;
  factor: number | string | null;
}

export async function listCatalog(kind: CatalogKind, term: string, lang: Language): Promise<AdminResult<AdminCatalogRow[]>> {
  const { data, error, status } = await supabase.rpc('admin_list_catalog', { p_kind: kind, p_term: term, p_lang: lang });
  if (error || !data) return { data: null, error, status };
  const rows = (data as RawRow[]).map((r) => ({
    id: r.id,
    nameNl: r.name_nl,
    nameFr: r.name_fr,
    nameEn: r.name_en,
    synonyms: r.synonyms,
    useCount: Number(r.use_count),
    matched: r.matched,
    measure: r.measure ?? null,
    factor: r.factor === null || r.factor === undefined ? null : Number(r.factor),
  }));
  return { data: rows, error: null, status };
}

export async function updateCatalogItem(
  kind: CatalogKind,
  id: string,
  nameNl: string | null,
  nameFr: string | null,
  nameEn: string | null,
  synonyms: string[],
  /** Units only (R-033). Without it the kind and factor stay as they are. */
  measure?: { measure: UnitMeasure; factor: number | null },
): Promise<AdminResult<null>> {
  const { error, status } = await supabase.rpc('admin_update_catalog', {
    p_kind: kind,
    p_id: id,
    p_name_nl: nameNl,
    p_name_fr: nameFr,
    p_name_en: nameEn,
    p_synonyms: synonyms,
    ...(kind === 'unit' && measure ? { p_measure: measure.measure, p_factor: measure.factor } : {}),
  });
  return { data: null, error, status };
}

export async function mergeCatalogItems(kind: CatalogKind, from: string, into: string): Promise<AdminResult<null>> {
  const { error, status } = await supabase.rpc('admin_merge_catalog', { p_kind: kind, p_from: from, p_into: into });
  return { data: null, error, status };
}

export async function deleteCatalogItem(kind: CatalogKind, id: string): Promise<AdminResult<null>> {
  const { error, status } = await supabase.rpc('admin_delete_catalog', { p_kind: kind, p_id: id });
  return { data: null, error, status };
}

/** Name of another item for the "already exists" message; the id comes from the database error. */
export async function fetchItemName(kind: CatalogKind, id: string, lang: Language): Promise<string> {
  const { data } = await supabase
    .from(kind === 'ingredient' ? 'ingredients' : 'units')
    .select('name_nl, name_fr, name_en')
    .eq('id', id)
    .maybeSingle();
  if (!data) return '';
  return displayName({ id, nameNl: data.name_nl, nameFr: data.name_fr, nameEn: data.name_en }, lang);
}

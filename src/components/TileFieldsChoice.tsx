import { t, useLanguage } from '../i18n/t';
import { TILE_FIELDS, setTileFields, useTileFields, type TileField } from '../lib/tileFields';

/** Which extras show on the overview tiles: four checkboxes, kept on the device. */
export function TileFieldsChoice() {
  useLanguage();
  const chosen = useTileFields();
  const toggle = (field: TileField, on: boolean) =>
    setTileFields(on ? [...chosen, field] : chosen.filter((f) => f !== field));
  return (
    <fieldset className="tile-fields">
      <legend>{t('tiles.legend')}</legend>
      {TILE_FIELDS.map((field) => (
        <label key={field} className="tile-fields-option">
          <input type="checkbox" checked={chosen.includes(field)} onChange={(e) => toggle(field, e.target.checked)} />
          <span>{t(`tiles.${field}`)}</span>
        </label>
      ))}
    </fieldset>
  );
}

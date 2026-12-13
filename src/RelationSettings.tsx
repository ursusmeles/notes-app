import type { RelationSources } from '../shared/databaseRows.mjs';
import { aggregateLabels, type Aggregate, type Property, type Value } from './databaseModel';
import { useRelations } from './DatabaseRelations';
import { t } from './language';
import { noteTitle } from './noteModel';

const numbers = ['number', 'currency', 'progress', 'formula'];
const aggregates = (target: Property): Aggregate[] =>
  target.type === 'checkbox' ? ['checked', 'percent'] : ['sum', 'average', 'min', 'max'];

function resolve(draft: Property, properties: Property[], sources: RelationSources) {
  const links = properties.filter(property => property.type === 'relation');
  const link = links.find(property => property.id === draft.relationId);
  const fields = sources.get(link?.databaseId ?? '')?.config.properties
    .filter(field => field.type === 'checkbox' || numbers.includes(field.type)) ?? [];
  const target = fields.find(field => field.id === draft.targetId);
  return { links, link, fields, target };
}

export function validRelationSettings(draft: Property, properties: Property[], sources: RelationSources) {
  if (draft.type === 'relation') return sources.has(draft.databaseId ?? '');
  if (draft.type !== 'rollup') return true;
  const { link, target } = resolve(draft, properties, sources);
  return Boolean(link && sources.has(link.databaseId ?? '') &&
    (draft.aggregate === 'count' || (target && draft.aggregate && aggregates(target).includes(draft.aggregate))));
}

export function RelationSettings({ draft, properties, onChange }: {
  draft: Property; properties: Property[]; onChange: (draft: Property) => void;
}) {
  const sources = useRelations();
  if (draft.type === 'relation') return <label>{t("Powiązana baza")}
    <select required value={draft.databaseId ?? ''} onChange={event => onChange({ ...draft, databaseId: event.currentTarget.value })}>
      <option disabled value="">{t("Wybierz bazę")}</option>
      {Array.from(sources, ([id, { note }]) => <option key={id} value={id}>{noteTitle(note)}</option>)}
    </select>
  </label>;

  const { links, link, fields, target } = resolve(draft, properties, sources);
  if (!links.length) return <p className="db-muted">{t("Najpierw dodaj właściwość Relacja.")}</p>;
  return <>
    <label>{t("Relacja")}<select required value={link?.id ?? ''} onChange={event => onChange({
      ...draft, relationId: event.currentTarget.value, targetId: undefined, currency: undefined, aggregate: 'count',
    })}>
      <option disabled value="">{t("Wybierz relację")}</option>
      {links.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
    </select></label>
    {link && <label>{t("Pole w powiązanej bazie")}<select value={draft.targetId ?? ''} onChange={event => {
      const field = fields.find(field => field.id === event.currentTarget.value);
      onChange({ ...draft, targetId: field?.id, aggregate: field ? aggregates(field)[0] : 'count',
        currency: field?.type === 'currency' ? field.currency : undefined });
    }}>
      {!target && draft.targetId && <option value={draft.targetId} disabled>{t("Pole niedostępne")}</option>}
      <option value="">{t("Liczba wpisów")}</option>
      {fields.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
    </select></label>}
    {target && <label>{t("Obliczenie")}<select value={draft.aggregate} onChange={event =>
      onChange({ ...draft, aggregate: event.currentTarget.value as Aggregate })}>
      {aggregates(target).map(op => <option key={op} value={op}>{t(aggregateLabels[op])}</option>)}
    </select></label>}
  </>;
}

export function RelationFilter({ property, value, onChange }: {
  property: Property; value: Value; onChange: (value: Value) => void;
}) {
  const entries = useRelations().get(property.databaseId ?? '')?.entries;
  return <select aria-label={t("Wartość filtra")} value={String(value ?? '')} onChange={event => onChange(event.currentTarget.value || null)}>
    <option value="">{t("Wybierz wpis")}</option>
    {entries && Array.from(entries, ([id, note]) => <option key={id} value={id}>{noteTitle(note)}</option>)}
  </select>;
}

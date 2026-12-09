'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';
import { ImagePlus } from 'lucide-react';

import {
  addMenuItems,
  removeMenuItem,
  setItemAvailable,
  setItemDigital,
  setItemMessage,
  setItemRequiresBuyerId,
  setItemPrice,
  setMinOrder,
  setItemCode,
  setItemSoldOut,
  setItemStock,
  type Outcome,
} from '@/app/merchant/actions';
import { uploadCatalogueImage } from '@/lib/catalogue-images';
import type { CatalogueExample } from '@nexg/contracts';

import { Panel, Pill } from './bits';
import { CatalogueCsv } from './catalogue-csv';

export interface ItemRow {
  id: string;
  section_id?: string | null;
  name: string;
  description: string | null;
  price_kes: number;
  available: boolean;
  age_restricted: boolean;
  sort: number;
  photo_path?: string | null;
  photo_url?: string | null;
  portion_size?: string | null;
  ingredients?: string | null;
  allergens?: string[];
  dietary_labels?: string[];
  availability_notes?: string | null;
  handling_notes?: string | null;
  storage_guidance?: string | null;
  prep_time_minutes?: number | null;
  sold_by?: string | null;
  unit_label?: string | null;
  unit_step?: number | null;
  unit_min?: number | null;
  unit_max?: number | null;
  price_is_estimate?: boolean | null;
  /** Undefined until the database has the column; the switch stays hidden. */
  sold_out?: boolean;
  /** Delivered as a code in the app; undefined until the database has it. */
  digital?: boolean;
  /** The buyer must give a passport or national ID (an eSIM); undefined until the database has it. */
  requires_buyer_id?: boolean;
  /** Whether the item takes a message; undefined until the database has it. */
  message?: { label: string | null; maxLength: number };
  /** The shop's own product code; undefined until the database has it. */
  code?: string | null;
  /** Counted per version instead, under Choices and versions. */
  hasVersions?: boolean;
  /** Each open branch's count (null: not counted), main branch first; undefined until the database has it. */
  stock?: ItemStock[];
}

export interface ItemStock {
  branchId: string;
  branchName: string;
  /** The business's main branch (orders go to it when the customer's location is unknown). */
  main: boolean;
  onHand: number | null;
}

export interface SectionRow {
  id: string;
  name: string;
}

const input =
  'border-border bg-surface focus:border-gold rounded-lg border px-3 py-2 text-[0.8125rem] font-semibold outline-none';

/**
 * The menu: on and off, prices, and new items.
 *
 * Availability is instant with no confirmation, because a kitchen that has
 * run out needs it off now. Prices save on their own button and go live for
 * the next order, since checkout reads the price from the same row.
 */
export function Menu({
  items,
  available,
  merchantId,
  sections,
  catalogueExample,
  minOrderKes,
}: {
  items: ItemRow[];
  available: number;
  merchantId: string;
  sections: SectionRow[];
  catalogueExample?: CatalogueExample;
  /** Undefined until the database has the column; the field stays hidden. */
  minOrderKes?: number | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [said, setSaid] = React.useState<Outcome | null>(null);
  const [edits, setEdits] = React.useState<Record<string, string>>({});
  // The item whose branch counts are open for editing, and the counts typed so far.
  const [stockOpen, setStockOpen] = React.useState<string | null>(null);
  const [stockDraft, setStockDraft] = React.useState<Record<string, string>>({});
  const [minOrder, setMinOrderDraft] = React.useState(
    minOrderKes == null ? '' : String(minOrderKes),
  );
  const minOrderDirty = minOrder !== (minOrderKes == null ? '' : String(minOrderKes));

  const run = async (key: string, action: () => Promise<Outcome>) => {
    setBusy(key);
    setSaid(null);
    const r = await action();
    setSaid(r);
    setBusy(null);
    if (r.ok) router.refresh();
    return r;
  };

  return (
    <>
      <Panel title="Your catalogue" note={`${available} of ${items.length} available to guests`}>
        {said && (
          <p
            role="status"
            className={`mb-3 rounded-lg px-3 py-2 text-[0.75rem] font-bold ${
              said.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'
            }`}
          >
            {said.message}
          </p>
        )}

        {minOrderKes !== undefined && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label
              htmlFor="min-order"
              className="text-muted text-[0.75rem] font-bold"
              title="Customers cannot check out a basket below this, after offers and before delivery."
            >
              Minimum order · KES
            </label>
            <input
              id="min-order"
              inputMode="numeric"
              placeholder="None"
              className={`${input} w-28 text-right tabular-nums`}
              value={minOrder}
              onChange={(e) => setMinOrderDraft(e.target.value.replace(/\D/g, ''))}
            />
            {minOrderDirty && (
              <button
                type="button"
                disabled={busy === 'min-order'}
                onClick={() =>
                  void run('min-order', () => setMinOrder(minOrder ? Number(minOrder) : null))
                }
                className="bg-gold text-ink rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold disabled:opacity-40"
              >
                {busy === 'min-order' ? '…' : 'Save'}
              </button>
            )}
          </div>
        )}

        <ul className="divide-border divide-y">
          {items.map((i) => {
            const draft = edits[i.id];
            const dirty = draft !== undefined && Number(draft) !== i.price_kes;
            return (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  {i.photo_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={i.photo_url}
                      alt=""
                      className="mb-2 h-12 w-12 rounded-lg object-cover"
                    />
                  )}
                  <p
                    className={`truncate text-[0.875rem] font-extrabold ${i.available ? '' : 'opacity-50'}`}
                  >
                    {i.name}
                    {i.age_restricted && (
                      <Pill tone="bg-danger-bg text-danger">
                        <span className="ml-1">21+</span>
                      </Pill>
                    )}
                    {i.available && i.sold_out && (
                      <Pill tone="bg-danger-bg text-danger">
                        <span className="ml-1">Sold out</span>
                      </Pill>
                    )}
                  </p>
                  {i.description && (
                    <p className="text-muted truncate text-[0.75rem] font-semibold">
                      {i.description}
                    </p>
                  )}
                  {(i.portion_size ||
                    i.ingredients ||
                    i.allergens?.length ||
                    i.dietary_labels?.length ||
                    i.availability_notes ||
                    i.handling_notes ||
                    i.storage_guidance ||
                    i.prep_time_minutes) && (
                    <p className="text-muted-light mt-1 line-clamp-2 text-[0.6875rem] font-semibold">
                      {[
                        i.portion_size,
                        i.ingredients,
                        i.allergens?.length ? `Allergens: ${i.allergens.join(', ')}` : null,
                        i.dietary_labels?.length ? `Dietary: ${i.dietary_labels.join(', ')}` : null,
                        i.availability_notes,
                        i.handling_notes,
                        i.storage_guidance,
                        i.prep_time_minutes ? `Item prep: ${i.prep_time_minutes} min` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {(i.code ||
                    (i.stock && !i.hasVersions && i.stock.some((b) => b.onHand !== null))) && (
                    <p className="text-muted mt-1 text-[0.6875rem] font-bold tabular-nums">
                      {[
                        i.code ? `Code ${i.code}` : null,
                        i.stock && !i.hasVersions
                          ? i.stock
                              .filter((b) => b.onHand !== null)
                              .map(
                                (b) =>
                                  `${i.stock!.length > 1 ? `${b.branchName}: ` : ''}${b.onHand} in stock`,
                              )
                              .join(' · ')
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-muted-light text-[0.6875rem] font-bold">KES</span>
                  <input
                    aria-label={`Price of ${i.name}`}
                    inputMode="numeric"
                    className={`${input} w-24 text-right tabular-nums`}
                    value={draft ?? String(i.price_kes ?? '')}
                    onChange={(e) =>
                      setEdits((p) => ({ ...p, [i.id]: e.target.value.replace(/\D/g, '') }))
                    }
                  />
                  {dirty && (
                    <button
                      type="button"
                      disabled={busy === `p${i.id}`}
                      onClick={async () => {
                        const r = await run(`p${i.id}`, () => setItemPrice(i.id, Number(draft)));
                        if (r.ok)
                          setEdits((p) => {
                            const rest = { ...p };
                            delete rest[i.id];
                            return rest;
                          });
                      }}
                      className="bg-gold text-ink rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold disabled:opacity-40"
                    >
                      {busy === `p${i.id}` ? '…' : 'Save'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy === i.id}
                    onClick={() => void run(i.id, () => setItemAvailable(i.id, !i.available))}
                    aria-pressed={i.available}
                    className={`w-16 rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                      i.available
                        ? 'bg-success-bg text-success'
                        : 'border-border-strong text-muted border'
                    }`}
                  >
                    {busy === i.id ? '…' : i.available ? 'ON' : 'OFF'}
                  </button>
                  {i.available && i.sold_out !== undefined && (
                    <button
                      type="button"
                      disabled={busy === `s${i.id}`}
                      onClick={() => void run(`s${i.id}`, () => setItemSoldOut(i.id, !i.sold_out))}
                      aria-pressed={i.sold_out}
                      title="Sold out keeps the item on the menu, marked sold out, so customers cannot order it."
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                        i.sold_out
                          ? 'bg-danger-bg text-danger'
                          : 'border-border-strong text-muted border'
                      }`}
                    >
                      {busy === `s${i.id}` ? '…' : i.sold_out ? 'Sold out' : 'In stock'}
                    </button>
                  )}
                  {i.code !== undefined && (
                    <button
                      type="button"
                      disabled={busy === `c${i.id}`}
                      onClick={() => {
                        const asked = window.prompt(
                          `Your own code for ${i.name}, as your till or stock system knows it. Your system uses it to send products and stock to NexG. Leave it empty to clear it.`,
                          i.code ?? '',
                        );
                        if (asked === null) return;
                        void run(`c${i.id}`, () => setItemCode(i.id, asked));
                      }}
                      title={i.code ? `Code ${i.code}` : 'Give this product your own code.'}
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                        i.code ? 'bg-bg text-ink' : 'border-border-strong text-muted border'
                      }`}
                    >
                      {busy === `c${i.id}` ? '…' : 'Code'}
                    </button>
                  )}
                  {i.stock && !i.hasVersions && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockOpen((open) => (open === i.id ? null : i.id));
                        setStockDraft(
                          Object.fromEntries(
                            i.stock!.map((b) => [
                              b.branchId,
                              b.onHand === null ? '' : String(b.onHand),
                            ]),
                          ),
                        );
                      }}
                      aria-expanded={stockOpen === i.id}
                      title="How many each branch has. Each order goes to the nearest branch that has it."
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors ${
                        i.stock.some((b) => b.onHand !== null)
                          ? 'bg-bg text-ink'
                          : 'border-border-strong text-muted border'
                      }`}
                    >
                      Stock
                    </button>
                  )}
                  {i.message && (
                    <button
                      type="button"
                      disabled={busy === `m${i.id}`}
                      onClick={() => {
                        const asked = window.prompt(
                          `What should customers be asked when they order ${i.name}? For example "Message on the cake". Leave it empty if it takes no message.`,
                          i.message?.label ?? '',
                        );
                        if (asked === null) return;
                        void run(`m${i.id}`, () =>
                          setItemMessage(i.id, asked, i.message?.maxLength ?? 100),
                        );
                      }}
                      aria-pressed={Boolean(i.message.label)}
                      title={
                        i.message.label
                          ? `Customers are asked "${i.message.label}".`
                          : 'Let customers add a message, such as the writing on a cake.'
                      }
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                        i.message.label
                          ? 'bg-success-bg text-success'
                          : 'border-border-strong text-muted border'
                      }`}
                    >
                      {busy === `m${i.id}` ? '…' : 'Message'}
                    </button>
                  )}
                  {i.digital !== undefined && (
                    <button
                      type="button"
                      disabled={busy === `g${i.id}`}
                      onClick={() => void run(`g${i.id}`, () => setItemDigital(i.id, !i.digital))}
                      aria-pressed={i.digital}
                      title="Digital: customers get a code in the app (an eSIM, a voucher), with no delivery."
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                        i.digital
                          ? 'bg-success-bg text-success'
                          : 'border-border-strong text-muted border'
                      }`}
                    >
                      {busy === `g${i.id}` ? '…' : 'Digital'}
                    </button>
                  )}
                  {i.requires_buyer_id !== undefined && (
                    <button
                      type="button"
                      disabled={busy === `n${i.id}`}
                      onClick={() =>
                        void run(`n${i.id}`, () =>
                          setItemRequiresBuyerId(i.id, !i.requires_buyer_id),
                        )
                      }
                      aria-pressed={i.requires_buyer_id}
                      title="Needs ID: checkout asks for the buyer's passport or national ID (an eSIM)."
                      className={`rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold transition-colors disabled:opacity-40 ${
                        i.requires_buyer_id
                          ? 'bg-success-bg text-success'
                          : 'border-border-strong text-muted border'
                      }`}
                    >
                      {busy === `n${i.id}` ? '…' : 'Needs ID'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${i.name}`}
                    onClick={() => {
                      if (window.confirm(`Delete ${i.name} from your menu?`))
                        void run(`d${i.id}`, () => removeMenuItem(i.id));
                    }}
                    className="text-muted hover:text-danger px-1 text-lg leading-none"
                  >
                    ×
                  </button>
                </div>

                {stockOpen === i.id && i.stock && (
                  <div className="border-border bg-bg basis-full rounded-lg border p-3">
                    <p className="text-muted mb-2 text-[0.6875rem] font-semibold">
                      How many each branch has. Each order goes to the customer’s nearest branch
                      that has it, and takes from that branch’s count. Once you count a product at a
                      branch, only branches that count it sell it. It shows as sold out when none of
                      them has any. Leave a branch empty if you don’t count it there.
                    </p>
                    <div className="flex flex-wrap items-end gap-3">
                      {i.stock.map((b) => (
                        <label key={b.branchId} className="flex flex-col gap-1">
                          <span className="text-muted text-[0.6875rem] font-bold">
                            {b.branchName}
                            {b.main && i.stock!.length > 1 ? ' (main)' : ''}
                          </span>
                          <input
                            inputMode="numeric"
                            placeholder="Not counted"
                            aria-label={`Stock of ${i.name} at ${b.branchName}`}
                            className={`${input} w-28 text-right tabular-nums`}
                            value={stockDraft[b.branchId] ?? ''}
                            onChange={(e) =>
                              setStockDraft((d) => ({
                                ...d,
                                [b.branchId]: e.target.value.replace(/\D/g, ''),
                              }))
                            }
                          />
                        </label>
                      ))}
                      <button
                        type="button"
                        disabled={busy === `k${i.id}`}
                        onClick={async () => {
                          const changed = i.stock!.filter(
                            (b) =>
                              (stockDraft[b.branchId] ?? '') !==
                              (b.onHand === null ? '' : String(b.onHand)),
                          );
                          if (!changed.length) {
                            setStockOpen(null);
                            return;
                          }
                          const r = await run(`k${i.id}`, async () => {
                            for (const b of changed) {
                              const typed = stockDraft[b.branchId] ?? '';
                              const result = await setItemStock(
                                i.id,
                                b.branchId,
                                typed === '' ? null : Number(typed),
                              );
                              if (!result.ok) return result;
                            }
                            return {
                              ok: true,
                              message:
                                changed.length === 1
                                  ? `Stock saved for ${changed[0]!.branchName}.`
                                  : `Stock saved for ${changed.length} branches.`,
                            };
                          });
                          if (r.ok) setStockOpen(null);
                        }}
                        className="bg-gold text-ink rounded-lg px-3 py-2 text-[0.6875rem] font-extrabold disabled:opacity-40"
                      >
                        {busy === `k${i.id}` ? '…' : 'Save stock'}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      <CatalogueCsv
        merchantId={merchantId}
        items={items}
        sections={sections}
        example={catalogueExample}
      />

      <AddItem
        merchantId={merchantId}
        sections={sections}
        run={run}
        busy={busy === 'add'}
        catalogueExample={catalogueExample}
      />
    </>
  );
}

function AddItem({
  merchantId,
  sections,
  run,
  busy,
  catalogueExample,
}: {
  merchantId: string;
  sections: SectionRow[];
  run: (key: string, action: () => Promise<Outcome>) => Promise<Outcome>;
  busy: boolean;
  catalogueExample?: CatalogueExample;
}) {
  const [items, setItems] = React.useState([
    {
      name: '',
      description: '',
      price: '',
      ageRestricted: false,
      photoPath: null as string | null,
      photoUrl: null as string | null,
    },
  ]);
  const [sectionId, setSectionId] = React.useState(sections[0]?.id ?? '');
  const [newSection, setNewSection] = React.useState('');
  const [uploadingImage, setUploadingImage] = React.useState<number | null>(null);
  const [imageError, setImageError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run('add', () =>
      addMenuItems({
        merchantId,
        sectionId: sectionId || null,
        newSection,
        items: items.map((item) => ({
          name: item.name,
          description: item.description,
          priceKes: Number(item.price),
          ageRestricted: item.ageRestricted,
          photoPath: item.photoPath,
        })),
      }),
    );
    if (r.ok) {
      setItems([
        {
          name: '',
          description: '',
          price: '',
          ageRestricted: false,
          photoPath: null,
          photoUrl: null,
        },
      ]);
      setNewSection('');
    }
  };

  return (
    <Panel title="Add products">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-muted text-[0.8125rem]">
          Add one or several items at once. The examples below are category-specific prompts; enter
          your actual details and price.
        </p>
        <div className="space-y-3">
          {items.map((item, index) => (
            <fieldset
              key={index}
              disabled={busy}
              className="border-border grid gap-3 rounded-xl border p-3 disabled:opacity-70 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-start"
            >
              <legend className="text-ink px-1 text-xs font-bold">Product {index + 1}</legend>
              <div className="grid gap-3">
                <input
                  className={input}
                  placeholder={catalogueExample?.name ?? 'Name guests will recognize'}
                  aria-label={`Product ${index + 1} name`}
                  value={item.name}
                  onChange={(e) =>
                    setItems((current) =>
                      current.map((row, rowIndex) =>
                        rowIndex === index ? { ...row, name: e.target.value } : row,
                      ),
                    )
                  }
                  required
                />
                <input
                  className={input}
                  placeholder={catalogueExample?.description ?? 'Useful details guests should know'}
                  aria-label={`Product ${index + 1} description`}
                  maxLength={400}
                  value={item.description}
                  onChange={(e) =>
                    setItems((current) =>
                      current.map((row, rowIndex) =>
                        rowIndex === index ? { ...row, description: e.target.value } : row,
                      ),
                    )
                  }
                />
              </div>
              <input
                className={input}
                placeholder={catalogueExample?.pricePlaceholder ?? 'e.g. 1,200'}
                aria-label={`Product ${index + 1} price in KES`}
                inputMode="numeric"
                value={item.price}
                onChange={(e) =>
                  setItems((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index
                        ? { ...row, price: e.target.value.replace(/\D/g, '') }
                        : row,
                    ),
                  )
                }
                required
              />
              <div className="sm:col-span-3">
                <label
                  htmlFor={`catalogue-photo-${index}`}
                  className="border-border-strong text-ink hover:border-ink flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold"
                >
                  {uploadingImage === index ? (
                    'Uploading photo…'
                  ) : item.photoPath ? (
                    'Replace item photo'
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                      Add item photo
                    </>
                  )}
                  <input
                    id={`catalogue-photo-${index}`}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={busy || uploadingImage !== null}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (!file) return;
                      setImageError(null);
                      setUploadingImage(index);
                      void uploadCatalogueImage(merchantId, file).then((result) => {
                        setUploadingImage(null);
                        if (!result.ok) {
                          setImageError(result.message);
                          return;
                        }
                        setItems((current) =>
                          current.map((row, rowIndex) =>
                            rowIndex === index
                              ? { ...row, photoPath: result.path, photoUrl: result.url }
                              : row,
                          ),
                        );
                      });
                    }}
                  />
                </label>
                <p className="text-muted-light mt-1 text-[0.6875rem]">
                  {catalogueExample?.photoHint ?? 'Choose a clear item or service photo.'} JPEG,
                  PNG, or WebP up to 5 MB.
                </p>
                {item.photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.photoUrl}
                    alt={item.name || `Catalogue item ${index + 1}`}
                    className="mt-2 h-16 w-16 rounded-lg object-cover"
                  />
                )}
              </div>
              <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                <label className="flex min-h-11 items-center gap-2 text-[0.8125rem] font-semibold">
                  <input
                    type="checkbox"
                    checked={item.ageRestricted}
                    onChange={(e) =>
                      setItems((current) =>
                        current.map((row, rowIndex) =>
                          rowIndex === index ? { ...row, ageRestricted: e.target.checked } : row,
                        ),
                      )
                    }
                  />
                  Age restricted
                </label>
                {items.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove product ${index + 1}`}
                    onClick={() =>
                      setItems((current) => current.filter((_, rowIndex) => rowIndex !== index))
                    }
                    className="text-danger min-h-11 px-2 text-xs font-bold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </fieldset>
          ))}
        </div>
        {imageError && (
          <p role="alert" className="text-danger text-xs font-semibold">
            {imageError}
          </p>
        )}
        <button
          type="button"
          disabled={items.length >= 50 || busy}
          onClick={() =>
            setItems((current) => [
              ...current,
              {
                name: '',
                description: '',
                price: '',
                ageRestricted: false,
                photoPath: null,
                photoUrl: null,
              },
            ])
          }
          className="border-border-strong text-ink hover:border-ink min-h-11 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50"
        >
          Add another product
        </button>
        <p className="text-muted-light text-xs">{items.length} of 50 products in this batch</p>
        {sections.length > 0 && (
          <select
            className={input}
            disabled={busy || uploadingImage !== null}
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
            aria-label="Section"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="">New section…</option>
          </select>
        )}
        {(sections.length === 0 || sectionId === '') && (
          <input
            className={input}
            disabled={busy}
            placeholder="Catalogue section, e.g. Drinks or Skincare"
            aria-label="New catalogue section name"
            value={newSection}
            onChange={(e) => setNewSection(e.target.value)}
          />
        )}
        <button
          disabled={busy}
          className="bg-ink min-h-11 rounded-lg px-4 py-2 text-[0.8125rem] font-extrabold text-white disabled:opacity-50"
        >
          {busy ? 'Adding…' : `Add ${items.length} item${items.length === 1 ? '' : 's'}`}
        </button>
      </form>
    </Panel>
  );
}

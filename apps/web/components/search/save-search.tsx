"use client";

import { ALERTS, SEARCH_NAME_MAX, searchKey, writeSearch, type SearchQuery } from "@liber/validators";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { loadAreas } from "../../lib/areas";
import { placeInView, placeName, searchName } from "../../lib/search-words";
import { useMedia } from "../../lib/use-media";
import { changeSearch, deleteSearch, saveSearch } from "../../server/search/saved-actions";
import type { SavedMark, SavedMarks } from "../../server/search/saved-searches";
import { Icon } from "../icon";
import { call } from "../ui/call";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, Field, Input, Refusal, Segments, SubmitButton } from "../ui/form";
import { useSending } from "../ui/sending";
import { toast, toastRefusal } from "../ui/toast";
import { useCloseOnBack } from "./filter-menu";
import styles from "./save-search.module.css";
import { searchDropped, searchKept, useSavedMarks } from "./saved-marks";
import { useSearch } from "./search-context";
import { isStillAt } from "./still-at";

const ALL_OF_THEM = { href: "/saved/searches", label: "Saved searches" };

/** Keeps this search and tells about new buyers. A search that was saved before says so and can be changed here. */
export function SaveSearch({ fromServer }: { fromServer: SavedMarks }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { key, mark, name, text } = useSaved(fromServer);
  return (
    <>
      <button aria-haspopup="dialog" className={`button ${mark ? "secondary" : ""} ${styles.save}`} onClick={() => setOpen(true)} type="button">
        <Icon name={mark ? "check" : "bookmark"} size={20} /><span>{mark ? "Saved" : <>Save<span className={styles.more}> search</span></>}</span>
      </button>
      <Dialog onClose={close} open={open} title={mark ? "Saved search" : "Save search"}>
        <CloseOnBack close={close} />
        <SearchForm
          key={mark?.id ?? key}
          mark={mark ?? { alert: "DAILY", id: null, name }}
          onDone={(kept) => {
            close();
            searchKept(kept);
            toast(mark ? "Saved" : "Search saved", ALL_OF_THEM, kept.id);
          }}
          onDelete={() => { close(); if (mark) sayDeleted(mark); }}
          query={text}
          searchKey={key}
        />
      </Dialog>
    </>
  );
}

function CloseOnBack({ close }: { close: () => void }) {
  useCloseOnBack(close);
  return null;
}

/** Where nobody fits yet: keeps this search with one press, under the name it would get anyway. */
export function TellMe({ fromServer, onDone }: {
  fromServer: SavedMarks;
  /** Before the button makes way for the words, unless they have gone on somewhere else meanwhile. */
  onDone: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [pending, send] = useSending();
  const { mark, name, text } = useSaved(fromServer);
  if (mark && mark.alert !== "OFF") return <p className="soft">We&apos;ll tell you about new buyers.</p>;
  const keep = () => send(async () => {
    const result = await call(saveSearch, { alert: "DAILY", name: mark?.name ?? name, query: text });
    if (!result.ok) return result.code === "CONFLICT" ? toast(result.message, ALL_OF_THEM) : toastRefusal(result);
    if (isStillAt(button.current)) onDone();
    searchKept(result.data!);
    toast("Search saved", ALL_OF_THEM, result.data!.id);
  });
  return <button className="button secondary" data-busy={pending ? "" : undefined} onClick={() => { if (!pending) keep(); }} ref={button} type="button">Tell me about new buyers</button>;
}

/** This search as it is or would be kept. */
function useSaved(fromServer: SavedMarks) {
  const { area, home, query } = useSearch();
  const near = useNear(query);
  const key = searchKey(query);
  const mark = useSavedMarks(fromServer).find((one) => one.key === key) ?? null;
  return { key, mark, name: searchName(query, { area: area && placeName(area), home: home?.name, near }), text: writeSearch(query) };
}

/** What a piece of the map is called after. Known by the time somebody saves it. */
function useNear(query: SearchQuery) {
  const [near, setNear] = useState<{ name: string | null; query: SearchQuery } | null>(null);
  useEffect(() => {
    if (!query.map) return;
    let gone = false;
    loadAreas().then(({ areas }) => { if (!gone) setNear({ name: placeInView(query, areas), query }); }, () => {});
    return () => { gone = true; };
  }, [query]);
  return near?.query === query ? near.name : null;
}

/** Name and alert of a search, new (`id` is null) or kept already. */
export function SearchForm({ mark, onDelete, onDone, query, searchKey: key }: {
  mark: Pick<SavedMark, "alert" | "name"> & { id: string | null };
  onDelete?: () => void;
  onDone: (mark: SavedMark) => void;
  query: string;
  searchKey: string;
}) {
  const { id } = mark;
  const [draft, setDraft] = useState(mark);
  // On a phone the suggested name is good enough, and no keyboard hides the rest.
  const typing = useMedia("(min-width: 640px) and (pointer: fine)");
  const fields = (
    <DialogBody>
      <Field label="Name" name="name">
        <Input
          autoComplete="off" data-focus={typing ? "" : undefined} maxLength={SEARCH_NAME_MAX} onChange={({ target: { value } }) => setDraft({ ...draft, name: value })}
          onFocus={({ currentTarget }) => currentTarget.select()} value={draft.name}
        />
      </Field>
      <Field group label="Tell me about new buyers" name="alert">
        <Segments block onValue={(value) => setDraft({ ...draft, alert: value as SavedMark["alert"] })} options={[...ALERTS]} value={draft.alert} />
      </Field>
    </DialogBody>
  );
  if (id === null) {
    return (
      <ActionForm
        action={saveSearch}
        fields={{ query }}
        onSuccess={({ data }) => { if (data) onDone(data); }}
        refused={(refusal) => <Refusal action={refusal.code === "CONFLICT" ? <Link className="link" href={ALL_OF_THEM.href}>{ALL_OF_THEM.label}</Link> : undefined} refusal={refusal} />}
      >
        {fields}
        <DialogFoot><SubmitButton data-focus={typing ? undefined : ""}>Save search</SubmitButton></DialogFoot>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={changeSearch} fields={{ id }} onSuccess={({ data }) => onDone({ ...draft, at: data!.at, id, key, name: draft.name.trim() })}>
      {fields}
      <DialogFoot>
        {onDelete ? <DeleteSearch id={id} onDone={onDelete} /> : null}
        <SubmitButton data-focus={typing ? undefined : ""}>Save</SubmitButton>
      </DialogFoot>
    </ActionForm>
  );
}

/** Says that a search is gone, with the way back. `viewedAt`: what came in after that is still new. */
export function sayDeleted(search: SavedMark & { viewedAt?: string }) {
  const { alert, id, key, name, viewedAt } = search;
  const undo = { label: "Undo", onClick: async () => {
    const result = await call(saveSearch, { alert, name, query: key, ...(viewedAt ? { viewedAt } : {}) });
    if (result.ok) return result.data && searchKept(result.data);
    if (result.code === "SIGNED_OUT") toastRefusal(result); else toast(result.message, undo);
  } };
  toast("Search deleted", undo, id);
}

function DeleteSearch({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="button danger-quiet"
      data-busy={busy ? "" : undefined}
      onClick={async () => {
        setBusy(true);
        const result = await call(deleteSearch, { id });
        setBusy(false);
        if (!result.ok) return toastRefusal(result);
        searchDropped(id);
        onDone();
      }}
      type="button"
    >
      Delete
    </button>
  );
}

"use client";

import { useState } from "react";
import {
  chooseBankAccountsAction,
  finishBankLinkAction,
  reconnectBankAction,
  removePlaidKeysAction,
  savePlaidKeysAction,
  startBankLinkAction,
  syncBankAction,
  unlinkBankAction,
} from "@/app/actions";
import { addDays, formatDate } from "@/lib/dates";
import type { BanksView } from "@/lib/server/bank-sync";
import { HISTORY_DAYS, SYNC_RANGES, type SyncRange } from "@/lib/sync-range";
import { BankLogo } from "./bank-logo";
import { Modal } from "./modal";
import { useSave, useToast } from "./toast";

type Bank = BanksView["links"][number];

interface PlaidWindow {
  Plaid?: {
    create(options: {
      token: string;
      onSuccess(
        publicToken: string,
        details: { institution: { name: string } | null },
      ): void;
      onExit(error: { display_message: string | null } | null): void;
    }): { open(): void; destroy(): void };
  };
}

let script: Promise<void> | undefined;
/** Plaid's own window. Loaded only when someone links a bank. */
const loadPlaid = () =>
  (script ??= new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    tag.onload = () => resolve();
    tag.onerror = () => {
      script = undefined;
      tag.remove();
      reject(new Error("Plaid didn't load."));
    };
    document.head.append(tag);
  }));

/** Opens Plaid's window. The bank password is only ever typed there. */
function usePlaid() {
  const show = useToast();
  const [busy, save] = useSave();
  const [opening, setOpening] = useState(false);
  const open = (
    target: { kind: "bank" | "investment" } | { linkId: string },
    then: (publicToken: string, name: string) => void,
  ) =>
    save(
      () => startBankLinkAction(target),
      async (token) => {
        setOpening(true);
        try {
          await loadPlaid();
          const handler = (window as PlaidWindow).Plaid!.create({
            token,
            onSuccess(publicToken, details) {
              then(publicToken, details.institution?.name ?? "Bank");
              handler.destroy();
            },
            onExit(error) {
              if (error)
                show(error.display_message ?? "The bank wasn't linked.", true);
              handler.destroy();
            },
          });
          handler.open();
        } catch {
          show("Plaid's window didn't load. Try again.", true);
        } finally {
          setOpening(false);
        }
      },
    );
  return [busy || opening, open] as const;
}

export function BankSync({ banks }: { banks: BanksView }) {
  const [saving, save] = useSave();
  const [opening, openPlaid] = usePlaid();
  const [editingKeys, setEditingKeys] = useState(false);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState<Bank | null>(null);
  const [syncing, setSyncing] = useState<Bank | null>(null);
  const busy = saving || opening;
  const chosenBank = banks.links.find((l) => l.id === choosing);

  if (!banks.ready)
    return (
      <p className="mt-1 text-soft">
        Not set up on this server yet. Whoever runs it needs to follow “Bank
        sync” in the README.
      </p>
    );

  const link = (kind: "bank" | "investment") =>
    openPlaid({ kind }, (publicToken, name) =>
      save(() => finishBankLinkAction({ publicToken, name }), setChoosing),
    );

  return (
    <>
      <p className="mt-1 text-soft">
        Bring in new transactions every morning through your own Plaid account.
      </p>
      {banks.keys ? (
        <>
          <ul className="mt-3 divide-y divide-line">
            {banks.links.map((l) => (
              <BankRow
                key={l.id}
                bank={l}
                busy={busy}
                onSync={() =>
                  // The first time, it reads everything.
                  l.synced
                    ? setSyncing(l)
                    : save(() => syncBankAction({ id: l.id }))
                }
                onSignIn={() =>
                  openPlaid({ linkId: l.id }, () =>
                    save(
                      () => reconnectBankAction(l.id),
                      // Anything newly shared still needs a yes or no.
                      (undecided) => undecided && setChoosing(l.id),
                    ),
                  )
                }
                onFindAccounts={() => save(() => reconnectBankAction(l.id))}
                onChoose={() => setChoosing(l.id)}
                onUnlink={() => setUnlinking(l)}
              />
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              className="button"
              disabled={busy}
              onClick={() => link("bank")}
            >
              Link a bank or card
            </button>
            <button
              className="button-quiet"
              disabled={busy}
              onClick={() => link("investment")}
            >
              Link investments
            </button>
          </div>
          <p className="mt-3 text-sm text-soft">
            Account missing from a linked bank? Use Share more accounts on that
            bank and tick it on the bank&apos;s own page. Linking the same bank
            twice can break the first link.
          </p>
          <p className="mt-3 text-sm text-soft">
            On Plaid&apos;s free Trial plan, each bank you link permanently uses
            one of 10 connections, even if you unlink it later.
          </p>
          <p className="mt-4 text-soft">
            Plaid client ID ****{banks.keys.clientIdEnd}
            {banks.keys.environment === "sandbox" && " (test banks)"}{" "}
            <button
              className="min-h-11 px-1 font-semibold underline underline-offset-4"
              onClick={() => setEditingKeys(true)}
            >
              Change keys
            </button>
          </p>
        </>
      ) : (
        <button className="button mt-4" onClick={() => setEditingKeys(true)}>
          Add your Plaid keys
        </button>
      )}

      {editingKeys && (
        <KeysForm banks={banks} onClose={() => setEditingKeys(false)} />
      )}
      {chosenBank && chosenBank.accounts.length > 0 && (
        <ChooseAccounts
          key={chosenBank.id}
          bank={chosenBank}
          today={banks.today}
          onClose={() => setChoosing(null)}
        />
      )}
      {syncing && <SyncForm bank={syncing} onClose={() => setSyncing(null)} />}
      {unlinking && (
        <UnlinkForm bank={unlinking} onClose={() => setUnlinking(null)} />
      )}
    </>
  );
}

function BankRow({
  bank,
  busy,
  onSync,
  onSignIn,
  onFindAccounts,
  onChoose,
  onUnlink,
}: {
  bank: Bank;
  busy: boolean;
  onSync: () => void;
  onSignIn: () => void;
  onFindAccounts: () => void;
  onChoose: () => void;
  onUnlink: () => void;
}) {
  const active = bank.accounts.filter((a) => a.state === "in");
  const undecided = bank.accounts.filter((a) => a.state === "new");
  return (
    <li className="py-4">
      <h3 className="flex min-h-6 items-center gap-2 font-semibold break-words">
        {bank.hasLogo ? (
          <BankLogo link={bank.id} bank={bank.name} />
        ) : (
          bank.name
        )}
      </h3>
      <p className={bank.problem ? "text-ask" : "text-soft"}>
        {bank.problem ??
          (bank.synced ? `Last synced ${bank.synced}` : "Not synced yet")}
      </p>
      <ul className="mt-2 mb-4 divide-y divide-line border-y border-line">
        {bank.accounts.map((a) => (
          <li
            key={a.id}
            className="flex flex-wrap items-baseline justify-between gap-x-4 py-2"
          >
            <span className="min-w-0 break-words">
              <AccountName {...a} />
            </span>
            <span
              className={
                a.state === "new" ? "text-ask" : "text-soft tabular-nums"
              }
            >
              {a.state === "new"
                ? "Not imported yet"
                : a.state === "out"
                  ? "Not imported"
                  : a.count
                    ? `${a.count.toLocaleString("en-US")} ${a.count === 1 ? "transaction" : "transactions"}`
                    : `None since ${formatDate(a.since)}`}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-3">
        {bank.needsSignIn ? (
          <button className="button" disabled={busy} onClick={onSignIn}>
            Sign in again
          </button>
        ) : (
          active.length > 0 && (
            <button className="button-quiet" disabled={busy} onClick={onSync}>
              {busy ? "Working…" : "Sync now"}
            </button>
          )
        )}
        {bank.accounts.length ? (
          <button
            className={undecided.length ? "button" : "button-quiet"}
            disabled={busy}
            onClick={onChoose}
          >
            {undecided.length ? "Choose accounts" : "Change accounts"}
          </button>
        ) : (
          <button
            className="button-quiet"
            disabled={busy}
            onClick={onFindAccounts}
          >
            Find accounts
          </button>
        )}
        {!bank.needsSignIn && (
          <button className="button-quiet" disabled={busy} onClick={onSignIn}>
            Share more accounts
          </button>
        )}
        <button className="button-quiet" disabled={busy} onClick={onUnlink}>
          Unlink
        </button>
      </div>
    </li>
  );
}

function KeysForm({
  banks,
  onClose,
}: {
  banks: BanksView;
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [environment, setEnvironment] = useState("production");
  return (
    <Modal title="Your Plaid keys" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            () => savePlaidKeysAction({ clientId, secret, environment }),
            onClose,
          );
        }}
      >
        <p>
          Copy these from{" "}
          <a
            className="underline underline-offset-4"
            href="https://dashboard.plaid.com/developers/keys"
            target="_blank"
            rel="noreferrer"
          >
            Keys in your Plaid dashboard
          </a>
          . The secret is stored encrypted and never shown again.
        </p>
        <label>
          <span className="label">Client ID</span>
          <input
            className="field"
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          />
        </label>
        <label>
          <span className="label">
            {environment === "sandbox"
              ? "Sandbox secret"
              : "Production secret (not Sandbox)"}
          </span>
          <input
            className="field"
            type="password"
            required
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </label>
        {banks.sandboxAllowed && (
          <label>
            <span className="label">Banks</span>
            <select
              className="field"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
            >
              <option value="production">Real banks</option>
              <option value="sandbox">Plaid&apos;s test banks</option>
            </select>
          </label>
        )}
        <div className="flex flex-wrap gap-3">
          <button className="button" disabled={busy}>
            {busy ? "Checking…" : "Save keys"}
          </button>
          {banks.keys && banks.links.length === 0 && (
            <button
              type="button"
              className="button-quiet"
              disabled={busy}
              onClick={() => save(removePlaidKeysAction, onClose)}
            >
              Remove keys
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

function UnlinkForm({ bank, onClose }: { bank: Bank; onClose: () => void }) {
  const [busy, save] = useSave();
  const [erase, setErase] = useState(false);
  const count = bank.accounts.reduce((n, a) => n + a.count, 0);
  const amount = `${count.toLocaleString("en-US")} ${count === 1 ? "transaction" : "transactions"}`;
  return (
    <Modal title={`Unlink ${bank.name}?`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(() => unlinkBankAction({ id: bank.id, erase }), onClose);
        }}
      >
        <p>
          Plaid loses access to this bank and it stops syncing. Linking it again
          uses another connection.
        </p>
        {count > 0 && (
          <fieldset className="mt-4">
            <legend className="label">
              What should happen to its {amount}?
            </legend>
            {(
              [
                [false, "Keep them", "Linking again carries on from here."],
                [
                  true,
                  "Delete them",
                  "Also deletes its accounts here and your category changes. This can't be undone.",
                ],
              ] as const
            ).map(([value, title, detail]) => (
              <label key={title} className="flex gap-3 py-2">
                <input
                  type="radio"
                  name="erase"
                  className="mt-0.5"
                  checked={erase === value}
                  onChange={() => setErase(value)}
                />
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-soft">{detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <button className="button mt-4" disabled={busy}>
          {busy ? "Working…" : erase ? `Unlink and delete ${amount}` : "Unlink"}
        </button>
      </form>
    </Modal>
  );
}

function SyncForm({ bank, onClose }: { bank: Bank; onClose: () => void }) {
  const [busy, save] = useSave();
  const [range, setRange] = useState<SyncRange>("month");
  const [sure, setSure] = useState(false);
  const sync = () =>
    save(() => syncBankAction({ id: bank.id, range }), onClose);
  if (sure)
    return (
      <Modal key="sure" title="Are you sure?" onClose={onClose}>
        <p>
          Transactions older than a year are unlikely to change. This reads
          everything Plaid has, usually about two years, including from before
          your accounts&apos; start dates.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="button" disabled={busy} onClick={sync}>
            {busy ? "Syncing…" : "Sync all time"}
          </button>
          <button
            className="button-quiet"
            disabled={busy}
            onClick={() => setSure(false)}
          >
            Go back
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal key="range" title={`Sync ${bank.name}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (range === "all") setSure(true);
          else sync();
        }}
      >
        <fieldset>
          <legend className="label">How far back?</legend>
          {(Object.keys(SYNC_RANGES) as SyncRange[]).map((r) => (
            <label key={r} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="range"
                checked={range === r}
                onChange={() => setRange(r)}
              />
              {SYNC_RANGES[r].label}
            </label>
          ))}
        </fieldset>
        <button className="button mt-4" disabled={busy}>
          {busy ? "Syncing…" : "Sync"}
        </button>
      </form>
    </Modal>
  );
}

function ChooseAccounts({
  bank,
  today,
  onClose,
}: {
  bank: Bank;
  today: string;
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const [choices, setChoices] = useState(() =>
    bank.accounts.map((a) => ({
      id: a.id,
      include: a.state !== "out",
      since: a.since,
    })),
  );
  const change = (id: string, next: { include?: boolean; since?: string }) =>
    setChoices((all) => all.map((c) => (c.id === id ? { ...c, ...next } : c)));
  return (
    <Modal title={`${bank.name} accounts`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(
            () => chooseBankAccountsAction({ linkId: bank.id, choices }),
            () => {
              onClose();
              if (choices.some((c) => c.include))
                save(() => syncBankAction({ id: bank.id }));
            },
          );
        }}
      >
        <p>Choose what to import. You can nickname accounts in Settings.</p>
        <ul className="mt-3 divide-y divide-line">
          {bank.accounts.map((a) => {
            const c = choices.find((x) => x.id === a.id)!;
            return (
              <li key={a.id} className="py-3">
                <label className="flex min-h-11 items-center gap-3 font-semibold">
                  <input
                    type="checkbox"
                    checked={c.include}
                    onChange={(e) =>
                      change(a.id, { include: e.target.checked })
                    }
                  />
                  <span className="min-w-0 break-words">
                    <AccountName {...a} />
                  </span>
                </label>
                {c.include && (
                  <label className="mt-1 block pl-8">
                    <span className="label">Import from</span>
                    <input
                      className="field"
                      type="date"
                      required
                      min={addDays(today, -HISTORY_DAYS)}
                      max={today}
                      value={c.since}
                      onChange={(e) => change(a.id, { since: e.target.value })}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        <button className="button mt-4" disabled={busy}>
          Save and sync
        </button>
      </form>
    </Modal>
  );
}

function AccountName({
  name,
  nickname,
  mask,
}: Pick<Bank["accounts"][number], "name" | "nickname" | "mask">) {
  const details = [nickname && name, mask && `****${mask}`]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      {nickname ?? name}{" "}
      {details && <span className="font-normal text-soft">{details}</span>}
    </>
  );
}

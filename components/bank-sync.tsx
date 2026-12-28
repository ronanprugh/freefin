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
                own={banks.own}
                busy={busy}
                onSync={() => save(() => syncBankAction(l.id))}
                onSignIn={() =>
                  openPlaid({ linkId: l.id }, () =>
                    save(
                      () => reconnectBankAction(l.id),
                      // Anything newly shared still needs a place to go.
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
            Plaid client ID ending in {banks.keys.clientIdEnd}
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
          banks={banks}
          onClose={() => setChoosing(null)}
        />
      )}
      {unlinking && (
        <Modal
          title={`Unlink ${unlinking.name}?`}
          onClose={() => setUnlinking(null)}
        >
          <p>
            Plaid loses access to this bank and it stops syncing. Transactions
            already here stay. Linking it again uses another connection.
          </p>
          <button
            className="button mt-4"
            disabled={busy}
            onClick={() =>
              save(
                () => unlinkBankAction(unlinking.id),
                () => setUnlinking(null),
              )
            }
          >
            Unlink
          </button>
        </Modal>
      )}
    </>
  );
}

function BankRow({
  bank,
  own,
  busy,
  onSync,
  onSignIn,
  onFindAccounts,
  onChoose,
  onUnlink,
}: {
  bank: Bank;
  own: BanksView["own"];
  busy: boolean;
  onSync: () => void;
  onSignIn: () => void;
  onFindAccounts: () => void;
  onChoose: () => void;
  onUnlink: () => void;
}) {
  const active = bank.accounts.filter((a) => a.accountId);
  const undecided = bank.accounts.filter((a) => !a.accountId && !a.skipped);
  return (
    <li className="py-4">
      <h3 className="font-semibold break-words">{bank.name}</h3>
      <p className={bank.problem ? "text-ask" : "text-soft"}>
        {bank.problem ??
          (bank.synced ? `Last synced ${bank.synced}` : "Not synced yet")}
      </p>
      <ul className="mt-2 mb-4 divide-y divide-line border-y border-line">
        {bank.accounts.map((a) => {
          const here = own.find((o) => o.id === a.accountId);
          return (
            <li
              key={a.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 py-2"
            >
              <span className="min-w-0 break-words">
                {a.name}{" "}
                {a.mask && (
                  <span className="text-soft">ending in {a.mask}</span>
                )}
                {here && here.name !== a.name && (
                  <span className="text-soft">, saved as {here.name}</span>
                )}
              </span>
              <span
                className={
                  here || a.skipped ? "text-soft tabular-nums" : "text-ask"
                }
              >
                {here
                  ? here.count
                    ? `${here.count.toLocaleString("en-US")} ${here.count === 1 ? "transaction" : "transactions"}`
                    : `None since ${formatDate(a.since!)}`
                  : a.skipped
                    ? "Not imported"
                    : "Choose where it goes"}
              </span>
            </li>
          );
        })}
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

/** Overlaps what's already here, so late and pending charges aren't missed. */
const OVERLAP_DAYS = 7;
const NEW_ACCOUNT_DAYS = 90;

function ChooseAccounts({
  bank,
  banks,
  onClose,
}: {
  bank: Bank;
  banks: BanksView;
  onClose: () => void;
}) {
  const [busy, save] = useSave();
  const startFor = (target: string) => {
    const latest = banks.own.find((o) => o.id === target)?.latest;
    if (latest) return addDays(latest, -OVERLAP_DAYS);
    // Otherwise as far back as the other accounts, so totals cover the same time.
    const starts = banks.links
      .flatMap((l) => l.accounts.map((a) => a.since))
      .filter((d) => d !== null)
      .sort();
    return starts[0] ?? addDays(banks.today, -NEW_ACCOUNT_DAYS);
  };
  const [choices, setChoices] = useState(() =>
    bank.accounts.map((a) => {
      const twin = banks.own.find(
        (o) => o.name.toLowerCase() === a.name.toLowerCase(),
      );
      const target = a.skipped ? "skip" : (a.accountId ?? twin?.id ?? "");
      return { id: a.id, target, since: a.since ?? startFor(target) };
    }),
  );
  const change = (id: string, next: { target?: string; since?: string }) =>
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
              if (choices.some((c) => c.target !== "skip"))
                save(() => syncBankAction(bank.id));
            },
          );
        }}
      >
        <p>
          If you&apos;ve already uploaded an account, pick it here so nothing is
          added twice.
        </p>
        <ul className="mt-4 grid gap-5">
          {bank.accounts.map((a) => {
            const c = choices.find((x) => x.id === a.id)!;
            const others = choices
              .filter((x) => x.id !== a.id)
              .map((x) => x.target);
            return (
              <li key={a.id}>
                <label>
                  <span className="label">
                    {a.name}
                    {a.mask && ` ending in ${a.mask}`}
                  </span>
                  <select
                    className="field"
                    required
                    value={c.target}
                    onChange={(e) =>
                      change(a.id, {
                        target: e.target.value,
                        since: startFor(e.target.value),
                      })
                    }
                  >
                    <option value="" disabled>
                      Choose where it goes
                    </option>
                    {banks.own.map((o) => (
                      <option
                        key={o.id}
                        value={o.id}
                        disabled={others.includes(o.id)}
                      >
                        {o.name}
                      </option>
                    ))}
                    <option value="new">Add as a new account</option>
                    <option value="skip">Don&apos;t import</option>
                  </select>
                </label>
                {c.target && c.target !== "skip" && (
                  <label className="mt-2 block">
                    <span className="label">Import from</span>
                    <input
                      className="field"
                      type="date"
                      required
                      min={addDays(banks.today, -730)}
                      max={banks.today}
                      value={c.since}
                      onChange={(e) => change(a.id, { since: e.target.value })}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        <button className="button mt-5" disabled={busy}>
          Save and sync
        </button>
      </form>
    </Modal>
  );
}

"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import {
  useSendPasswordReset,
  useSetUserActive,
  useSetUserRole,
} from "@/hooks/useAdmin";
import type { AdminUser } from "@/lib/api/admin";
import { cn } from "@/lib/utils/cn";
import { formatRelativeTime } from "@/lib/utils/time";

type Pending = "deactivate" | "remove-admin" | null;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function Badge({ tone, children }: { tone: "brand" | "muted" | "danger"; children: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-md px-1.5 py-0.5 text-[11px] font-medium",
        tone === "brand" && "bg-brand-50 text-brand-700",
        tone === "muted" && "bg-ink-100 text-ink-600",
        tone === "danger" && "bg-danger-surface text-danger-ink",
      )}
    >
      {children}
    </span>
  );
}

function RoleBadge({ user }: { user: AdminUser }) {
  const copy = useI18n().t.admin.users;
  return (
    <Badge tone={user.role === "admin" ? "brand" : "muted"}>
      {user.role === "admin" ? copy.roleAdmin : copy.roleUser}
    </Badge>
  );
}

function StatusBadge({ user }: { user: AdminUser }) {
  const copy = useI18n().t.admin.users;
  return (
    <Badge tone={user.isActive ? "muted" : "danger"}>
      {user.isActive ? copy.active : copy.inactive}
    </Badge>
  );
}

function useUserFacts(user: AdminUser) {
  const { t, locale } = useI18n();
  const copy = t.admin.users;
  const signIn =
    [user.signIn.password ? copy.password : null, user.signIn.google ? copy.google : null]
      .filter(Boolean)
      .join(" · ") || "—";
  const lastLogin = user.lastLoginAt
    ? formatRelativeTime(user.lastLoginAt, locale)
    : t.admin.common.never;
  return { signIn, lastLogin };
}

function NameAndEmail({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const copy = useI18n().t.admin.users;
  return (
    <>
      <p className="font-medium break-words text-ink-900">
        {user.name}
        {isSelf ? <span className="ml-1.5 text-xs font-normal text-ink-400">({copy.you})</span> : null}
      </p>
      <p className="text-xs break-all text-ink-500">{user.email}</p>
    </>
  );
}

/**
 * What an admin can do to one account. Destructive changes (deactivating,
 * taking away admin) ask once inline; granting access and sending a reset
 * email do not, since both are easy to undo or harmless to repeat.
 *
 * Shared by the table row (tablet and up) and the phone card, so the two
 * layouts can never drift apart in behaviour.
 */
function UserActions({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const { t, locale } = useI18n();
  const copy = t.admin.users;
  const [confirming, setConfirming] = useState<Pending>(null);

  const setActive = useSetUserActive();
  const setRole = useSetUserRole();
  const sendReset = useSendPasswordReset();
  const isBusy = setActive.isPending || setRole.isPending || sendReset.isPending;
  const error = setActive.error ?? setRole.error ?? sendReset.error;

  if (isSelf) {
    return <p className="max-w-64 text-xs text-ink-400">{copy.selfHint}</p>;
  }

  const runConfirmed = () => {
    if (confirming === "deactivate") {
      setActive.mutate({ id: user.id, active: false });
    } else if (confirming === "remove-admin") {
      setRole.mutate({ id: user.id, role: "user" });
    }
    setConfirming(null);
  };

  return (
    <>
      {confirming ? (
        <div className="max-w-72 space-y-2">
          <p className="text-xs text-ink-700">
            {confirming === "deactivate"
              ? copy.confirmDeactivate(user.name)
              : copy.confirmRemoveAdmin(user.name)}
          </p>
          <div className="flex gap-1.5">
            <Button size="sm" onClick={runConfirmed}>
              {copy.confirm}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
              {t.admin.common.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {user.role === "admin" ? (
            <Button size="sm" variant="outline" disabled={isBusy} onClick={() => setConfirming("remove-admin")}>
              {copy.removeAdmin}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={isBusy || !user.isActive}
              onClick={() => setRole.mutate({ id: user.id, role: "admin" })}
            >
              {copy.makeAdmin}
            </Button>
          )}

          {user.isActive ? (
            <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => setConfirming("deactivate")}>
              {copy.deactivate}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={isBusy}
              onClick={() => setActive.mutate({ id: user.id, active: true })}
            >
              {copy.reactivate}
            </Button>
          )}

          {user.isActive ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={isBusy || sendReset.isSuccess}
              onClick={() => sendReset.mutate({ id: user.id, locale })}
            >
              {sendReset.isSuccess ? copy.resetSent : copy.sendReset}
            </Button>
          ) : null}

          {isBusy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin text-ink-400" /> : null}
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-danger-ink">
          {errorText(error)}
        </p>
      ) : null}
    </>
  );
}

/** One account as a table row — tablet width and up. */
export function UserRow({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const { signIn, lastLogin } = useUserFacts(user);

  return (
    <tr className="border-b border-hairline align-top last:border-b-0">
      <td className="py-3 pr-4">
        <NameAndEmail user={user} isSelf={isSelf} />
      </td>
      <td className="py-3 pr-4">
        <RoleBadge user={user} />
      </td>
      <td className="py-3 pr-4">
        <StatusBadge user={user} />
      </td>
      <td className="py-3 pr-4 text-xs text-ink-600">{signIn}</td>
      <td className="py-3 pr-4 tabular-nums text-ink-700">{user.designCount}</td>
      <td className="py-3 pr-4 text-xs text-ink-500">{lastLogin}</td>
      <td className="py-3">
        <UserActions user={user} isSelf={isSelf} />
      </td>
    </tr>
  );
}

/**
 * One account as a card — phones. A seven-column table only fits a phone by
 * scrolling sideways, which left the actions off-screen; here everything,
 * actions included, stacks in the width available.
 */
export function UserCard({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const copy = useI18n().t.admin.users;
  const { signIn, lastLogin } = useUserFacts(user);

  return (
    <li className="space-y-3 rounded-xl border border-hairline bg-panel p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <NameAndEmail user={user} isSelf={isSelf} />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <RoleBadge user={user} />
          <StatusBadge user={user} />
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-ink-400">{copy.columns.signIn}</dt>
          <dd className="mt-0.5 text-ink-700">{signIn}</dd>
        </div>
        <div>
          <dt className="text-ink-400">{copy.columns.designs}</dt>
          <dd className="mt-0.5 tabular-nums text-ink-700">{user.designCount}</dd>
        </div>
        <div>
          <dt className="text-ink-400">{copy.columns.lastLogin}</dt>
          <dd className="mt-0.5 text-ink-700">{lastLogin}</dd>
        </div>
      </dl>

      <div className="border-t border-hairline pt-3">
        <UserActions user={user} isSelf={isSelf} />
      </div>
    </li>
  );
}

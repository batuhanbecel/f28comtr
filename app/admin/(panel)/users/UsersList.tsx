'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import { canManageUser, OWNER_ID, type AdminRole } from '@/lib/admin/permissions';
import { userState, USER_STATE_LABELS, type UserRow } from '@/lib/admin/users.shared';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import { RoleBadge } from '../../_ui/RoleBadge';
import type { RowAction } from '../../_ui/RowActions';
import { SearchInput } from '../../_ui/SearchInput';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/AdminUserContext';
import { resetUserPasswordAction, setUserDisabledAction } from './actions';
import { TempPasswordPanel } from './TempPasswordPanel';
import { useListState } from '../../_ui/useListState';

type Tab = 'all' | 'admin' | 'editor' | 'author' | 'sender' | 'disabled';

interface Row {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  disabled: boolean;
  locked: boolean;
  twoFactor?: boolean;
  lastLoginAt?: string;
  owner?: true;
}

const TAB_LABELS: Record<Tab, string> = {
  all: 'Tümü',
  admin: 'Yönetici',
  editor: 'Editör',
  author: 'Yazar',
  sender: 'Gönderici',
  disabled: 'Devre dışı',
};

type Pending = { kind: 'reset' | 'disable'; row: Row } | null;

function matches(row: Row, q: string): boolean {
  if (!q) return true;
  const needle = q.toLocaleLowerCase('tr');
  return row.name.toLocaleLowerCase('tr').includes(needle) || row.email.toLocaleLowerCase('tr').includes(needle);
}

export function UsersList({ users, ownerName }: { users: UserRow[]; ownerName: string }) {
  const me = useAdminUser();
  const router = useRouter();
  const toast = useToast();
  const list = useListState<Tab>({ pageSize: 50 });
  const [pending, setPending] = useState<Pending>(null);
  const [busy, startBusy] = useTransition();
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);

  const tab: Tab = (Object.keys(TAB_LABELS) as Tab[]).includes(list.status) ? list.status : 'all';

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: users.length + 1, admin: 0, editor: 0, author: 0, sender: 0, disabled: 0 };
    for (const u of users) {
      c[u.role] += 1;
      if (u.disabled) c.disabled += 1;
    }
    return c;
  }, [users]);

  const rows = useMemo<Row[]>(() => {
    const ownerRow: Row = {
      id: OWNER_ID,
      name: `${ownerName} (ortam değişkeni)`,
      email: '',
      role: 'owner',
      disabled: false,
      locked: false,
      owner: true,
    };
    const filtered = users.filter((u) => {
      if (tab === 'disabled') return u.disabled;
      if (tab !== 'all') return u.role === tab;
      return true;
    });
    const all: Row[] = tab === 'all' ? [ownerRow, ...filtered] : filtered;
    return all.filter((r) => matches(r, list.q));
  }, [users, ownerName, tab, list.q]);

  const { pageRows, pageCount, page } = list.paginate(rows);
  const actor = { id: me.id, role: me.role };

  const rowActions = (row: Row): RowAction[] => {
    if (row.owner) return [];
    const target = { id: row.id, role: row.role };
    const actions: RowAction[] = [];
    if (canManageUser(actor, target, 'edit')) {
      actions.push({ label: 'Düzenle', href: `/admin/users/${encodeURIComponent(row.id)}` });
    }
    if (canManageUser(actor, target, 'password') && row.id !== me.id) {
      actions.push({ label: 'Şifre sıfırla', onSelect: () => setPending({ kind: 'reset', row }) });
    }
    if (canManageUser(actor, target, 'disable')) {
      actions.push(
        row.disabled
          ? { label: 'Etkinleştir', onSelect: () => runToggle(row, false) }
          : { label: 'Devre dışı bırak', variant: 'danger', onSelect: () => setPending({ kind: 'disable', row }) },
      );
    }
    return actions;
  };

  function runToggle(row: Row, disabled: boolean) {
    startBusy(async () => {
      const res = await setUserDisabledAction(row.id, disabled);
      setPending(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(disabled ? `${row.name} devre dışı bırakıldı.` : `${row.name} etkinleştirildi.`);
      router.refresh();
    });
  }

  function runReset(row: Row) {
    startBusy(async () => {
      const res = await resetUserPasswordAction(row.id);
      setPending(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTemp({ name: row.name, password: res.tempPassword });
      router.refresh();
    });
  }

  const columns: ListColumn<Row>[] = [
    {
      key: 'name',
      header: 'Ad',
      render: (row) =>
        row.owner ? (
          <span className="a-users-name">
            <span>{row.name}</span>
            <span className="a-fine">Salt okunur</span>
          </span>
        ) : (
          <span className="a-users-name">
            {canManageUser(actor, { id: row.id, role: row.role }, 'edit') ? (
              <Link href={`/admin/users/${encodeURIComponent(row.id)}`}>{row.name}</Link>
            ) : (
              <span>{row.name}</span>
            )}
            {row.id === me.id ? <span className="a-fine">Siz</span> : null}
          </span>
        ),
    },
    { key: 'email', header: 'E-posta', render: (row) => row.email || <span className="a-faint">—</span> },
    { key: 'role', header: 'Rol', width: '8rem', render: (row) => <RoleBadge role={row.role} /> },
    {
      key: 'state',
      header: 'Durum',
      width: '8rem',
      render: (row) => {
        const state = userState(row);
        return (
          <span className="a-users-name">
            <span className={`a-users-state a-users-state--${state}`}>{USER_STATE_LABELS[state]}</span>
            {row.twoFactor ? (
              <span className="a-fine" title="İki adımlı doğrulama açık">
                2FA
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'last',
      header: 'Son giriş',
      width: '9rem',
      mono: true,
      render: (row) =>
        row.owner ? (
          <span className="a-faint">—</span>
        ) : row.lastLoginAt ? (
          <RelativeTime iso={row.lastLoginAt} />
        ) : (
          <span className="a-faint">Hiç</span>
        ),
    },
  ];

  return (
    <>
      {temp ? (
        <TempPasswordPanel password={temp.password} name={temp.name}>
          <Button variant="ghost" onClick={() => setTemp(null)}>
            Kapat
          </Button>
        </TempPasswordPanel>
      ) : null}

      <div className="a-users-toolbar">
        <StatusTabs<Tab>
          label="Role göre filtrele"
          tabs={(Object.keys(TAB_LABELS) as Tab[]).map((value) => ({ value, label: TAB_LABELS[value], count: counts[value] }))}
          value={tab}
          onChange={list.setStatus}
        />
        <SearchInput value={list.q} onChange={list.setQ} label="Kullanıcı ara" placeholder="Ad veya e-posta…" />
      </div>

      <ListTable<Row>
        caption="Kullanıcılar"
        rows={pageRows}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => r.name}
        rowActions={rowActions}
        empty={list.q ? 'Aramayla eşleşen kullanıcı yok.' : 'Bu filtrede kullanıcı yok.'}
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />

      <ConfirmDialog
        open={pending?.kind === 'reset'}
        title="Şifre sıfırlansın mı?"
        confirmLabel="Şifreyi sıfırla"
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && runReset(pending.row)}
      >
        {pending?.row.name} için yeni bir geçici şifre oluşturulur ve tüm oturumları kapanır. Eski şifre artık çalışmaz.
      </ConfirmDialog>
      <ConfirmDialog
        open={pending?.kind === 'disable'}
        title="Kullanıcı devre dışı bırakılsın mı?"
        confirmLabel="Devre dışı bırak"
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && runToggle(pending.row, true)}
      >
        {pending?.row.name} giriş yapamaz ve açık oturumları hemen kapanır. Daha sonra yeniden etkinleştirebilirsiniz.
      </ConfirmDialog>
    </>
  );
}

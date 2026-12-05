'use client';

import { ROLE_LABELS, type AdminUserRole } from '@/lib/admin/permissions';
import { ROLE_HINTS, USER_FORM, type UserInput } from '@/lib/admin/users.shared';

import { SelectField, TextField } from '../../_ui/Field';

/** Ad / E-posta / Rol fields shared by the new-user form and the user editor. */
export function UserFields({
  value,
  onChange,
  roles,
  errors,
  disabled,
  roleLocked,
}: {
  value: UserInput;
  onChange: (next: UserInput) => void;
  /** Roles the actor may assign (the current role is always shown). */
  roles: readonly AdminUserRole[];
  errors?: Partial<Record<keyof UserInput, string>>;
  disabled?: boolean;
  /** Role shown but not changeable (own account, or not permitted). */
  roleLocked?: string;
}) {
  const options = (roles.includes(value.role) ? roles : [value.role, ...roles]).map((r) => ({
    value: r,
    label: ROLE_LABELS[r],
  }));
  return (
    <>
      <TextField
        label="Ad"
        required
        value={value.name}
        maxLength={USER_FORM.nameMax}
        error={errors?.name}
        disabled={disabled}
        onChange={(name) => onChange({ ...value, name })}
      />
      <TextField
        label="E-posta"
        type="email"
        required
        value={value.email}
        maxLength={USER_FORM.emailMax}
        error={errors?.email}
        disabled={disabled}
        hint="Giriş için kullanılır; küçük harfe çevrilir."
        onChange={(email) => onChange({ ...value, email })}
      />
      <SelectField<AdminUserRole>
        label="Rol"
        layout="segmented"
        value={value.role}
        options={options}
        disabled={disabled || Boolean(roleLocked)}
        hint={roleLocked ?? `${ROLE_LABELS[value.role]}: ${ROLE_HINTS[value.role]}.`}
        onChange={(role) => onChange({ ...value, role })}
      />
    </>
  );
}

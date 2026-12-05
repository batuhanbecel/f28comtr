import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface CommonProps {
  variant?: Variant;
  size?: 'md' | 'sm';
  icon?: IconName;
  block?: boolean;
  /** Icon-only button: `label` becomes aria-label and title. */
  iconOnly?: boolean;
  label?: string;
  children?: ReactNode;
}

function classes({ variant = 'secondary', size = 'md', block, iconOnly }: CommonProps, extra?: string) {
  return ['a-btn', `a-btn--${variant}`, size === 'sm' && 'a-btn--sm', block && 'a-btn--block', iconOnly && 'a-btn--icon', extra]
    .filter(Boolean)
    .join(' ');
}

/** Server/Client-safe button (no hooks). 44px tall by default. */
export function Button({
  variant,
  size,
  icon,
  block,
  iconOnly,
  label,
  children,
  className,
  type = 'button',
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={classes({ variant, size, block, iconOnly }, className)}
      aria-label={iconOnly ? label : rest['aria-label']}
      title={iconOnly ? label : rest.title}
      {...rest}
    >
      {icon ? <Icon name={icon} /> : null}
      {iconOnly ? null : children}
    </button>
  );
}

/** Link styled as a button. External links open in a new tab with ↗. */
export function ButtonLink({
  href,
  variant,
  size,
  icon,
  block,
  iconOnly,
  label,
  children,
  external,
  className,
}: CommonProps & { href: string; external?: boolean; className?: string }) {
  const content = (
    <>
      {icon ? <Icon name={icon} /> : null}
      {iconOnly ? null : children}
    </>
  );
  const cls = classes({ variant, size, block, iconOnly }, className);
  if (external) {
    return (
      <a href={href} className={cls} target="_blank" rel="noopener noreferrer" aria-label={iconOnly ? label : undefined}>
        {content}
      </a>
    );
  }
  return (
    <Link href={href} className={cls} aria-label={iconOnly ? label : undefined}>
      {content}
    </Link>
  );
}

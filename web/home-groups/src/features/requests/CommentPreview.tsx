import type { RequestTableFields } from '@contracts';
import { requestComment } from '../../entities/requestComment';
import { ru } from '../../shared/i18n/ru';
import styles from './Requests.module.css';

export function CommentPreview({ table }: { table: Pick<RequestTableFields, 'note' | 'extra'> }) {
  const text = requestComment(table);
  if (!text) return null;
  const excerpt = Array.from(text.replace(/\s+/g, ' '));
  const start = excerpt.length > 120 ? `${excerpt.slice(0, 120).join('').trimEnd()}…` : excerpt.join('');

  return (
    <details className={styles.commentPreview}>
      <summary className={styles.commentToggle}>
        <span className={styles.commentLabel}>{ru.contact.fields.note}</span>
        <span className={styles.commentExcerpt}>{start}</span>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className={styles.commentChevron}>
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <p className={styles.commentFull}>{text}</p>
    </details>
  );
}

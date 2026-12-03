import type { Row, RowGroup, SortState } from '../../shared/filters';
import { healthTone } from '../../entities/format';
import { ru } from '../../shared/i18n/ru';
import type { StrangeMark } from '@contracts';
import { EmptyState, GroupMarks, StrangeBadge, TableScroll } from '../../shared/ui';
import { displayCell, displayVerification } from './config';
import styles from './Reference.module.css';
import { displayAge } from '../../shared/AgeRangeField';

interface ReferenceTableProps {
  label: string;
  columns: readonly string[];
  groups: readonly RowGroup<Row>[];
  grouped: boolean;
  total: number;
  sort: SortState | null;
  selectedKey: string | null;
  titleOf: (key: string) => string;
  onSort: (column: string) => void;
  onSelect: (key: string) => void;
  onDoubleSelect?: (key: string) => void;
}

/** С какой длины имя может не уместиться в ячейке (около 15 em) и нужна подсказка с полным именем. */
const LEADER_TITLE_FROM = 20;

function Cell({ column, value, row }: { column: string; value: Row[string]; row: Row }) {
  const text = column === 'Данные проверены' ? displayVerification(value ?? null, row['_verifiedDaysAgo'])
    : column === 'Возраст' && typeof row['_ageDisplay'] === 'string' ? displayAge(row['_ageDisplay']) : displayCell(column, value ?? null);
  if (text === '') return <span className={styles.empty}>{ru.reference.emptyDash}</span>;
  const placedNew = column === 'Места' ? Number(row['_placedNew'] ?? 0) : 0;
  if (placedNew > 0) {
    // Число мест не трогаем: пометка рядом, а полный текст — для скринридера и подсказки.
    const label = ru.reference.placedNew(placedNew);
    return (
      <>
        <span className={styles.cellText}>{text}</span>
        <span className={styles.placedMark} title={`${label}. ${ru.reference.placedNewHint}`}>
          +{placedNew}
          <span className="visually-hidden"> {label.replace(/^\+\d+ /, '')}</span>
        </span>
      </>
    );
  }
  // Значок новой или пустой группы — только у ведущего: код теперь тоже стоит в таблице по умолчанию, и два значка
  // в одной строке читались бы как две пометки.
  if (column === 'Ведущий') {
    const marks = { isNew: Number(row['_isNew'] ?? 0) > 0, empty: Number(row['_isEmpty'] ?? 0) > 0 };
    const co = typeof row['_coLeader'] === 'string' && row['_coLeader'] !== '' ? row['_coLeader'] : null;
    // Ширина ограничена, чтобы длинное ФИО не раздвигало таблицу; полное имя доступно в подсказке.
    // Двое ведущих — двумя строками, одна под другой: через запятую это читалось как одно длинное имя.
    return (
      <span className={styles.leaderCell}>
        <GroupMarks g={marks} size={14} />
        <span className={styles.leaderNames}>
          <span className={styles.leaderName} title={text.length > LEADER_TITLE_FROM ? text : undefined}>
            {text}
          </span>
          {co && (
            <span className={styles.leaderName} title={co.length > LEADER_TITLE_FROM ? co : undefined}>
              {co}
            </span>
          )}
        </span>
      </span>
    );
  }
  if (column === 'Здоровье') {
    return <b className={`${styles.health} ${styles[`health_${healthTone(Number(value))}`]} num`}>{text}</b>;
  }
  if (column === 'Статус') {
    return (
      <>
        <span className={text === 'Функционирует' ? styles.dotOk : styles.dotWarn} aria-hidden="true">
          ●
        </span>{' '}
        {text}
      </>
    );
  }
  return <span className={styles.cellText} title={text.length > 24 ? text : undefined}>{text}</span>;
}

/** Метка человека из служебных ячеек строки (`_strangeBy`…): есть только у строк таблицы «Люди». */
function strangeOf(row: Row): StrangeMark | null {
  const by = row['_strangeBy'];
  const at = row['_strangeAt'];
  if (typeof by !== 'string' || typeof at !== 'string') return null;
  const note = row['_strangeNote'];
  return { by, at, note: typeof note === 'string' ? note : null };
}

const NUMERIC_ALIGN = new Set(['№', 'Мест свободно', 'Вместимость', 'Проверена, дн.', 'Здоровье', 'Групп', 'Участников', 'Подтверждено за 30 дн.', 'Заявка', 'В составе']);

export function ReferenceTable(props: ReferenceTableProps) {
  const { label, columns, groups, grouped, total, sort, selectedKey, titleOf, onSort, onSelect, onDoubleSelect } = props;
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);
  if (total > 0 && shown === 0) {
    return (
      <div className={styles.emptyBox}>
        <EmptyState>{ru.reference.empty}</EmptyState>
      </div>
    );
  }
  return (
    <TableScroll label={label}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.field === c;
              return (
                <th
                  key={c}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={NUMERIC_ALIGN.has(c) ? styles.thNum : undefined}
                >
                  <button type="button" className={styles.sortBtn} onClick={() => onSort(c)} aria-label={ru.reference.sortBy(c)}>
                    {c}
                    <span aria-hidden="true">{active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <GroupRows key={g.key || '__empty'} g={g} grouped={grouped} {...{ columns, selectedKey, titleOf, onSelect, onDoubleSelect }} />
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function GroupRows({
  g,
  grouped,
  columns,
  selectedKey,
  titleOf,
  onSelect,
  onDoubleSelect,
}: {
  g: RowGroup<Row>;
  grouped: boolean;
  columns: readonly string[];
  selectedKey: string | null;
  titleOf: (key: string) => string;
  onSelect: (key: string) => void;
  onDoubleSelect?: (key: string) => void;
}) {
  return (
    <>
      {grouped && (
        <tr className={styles.groupHead}>
          <th scope="rowgroup" colSpan={columns.length}>
            {g.key === '' ? ru.reference.notSpecified : g.key} · {g.rows.length}
          </th>
        </tr>
      )}
      {g.rows.map((row) => {
        const key = String(row['_key']);
        return (
          <tr
            key={key}
            className={`${styles.dataRow} ${selectedKey === key ? styles.selectedRow : ''}`}
            onClick={() => onSelect(key)}
            onDoubleClick={() => onDoubleSelect?.(key)}
          >
            {columns.map((c, i) => (
              <td key={c} className={NUMERIC_ALIGN.has(c) ? styles.tdNum : undefined}>
                {i === 0 ? (
                  <>
                    <button
                      type="button"
                      className={styles.openBtn}
                      aria-label={`Открыть карточку: ${titleOf(key)}`}
                      aria-current={selectedKey === key ? 'true' : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(key);
                      }}
                    >
                      <Cell column={c} value={row[c] ?? null} row={row} />
                    </button>
                    {/* Рядом с кнопкой, а не внутри неё: фокусируемый значок в кнопке недопустим. */}
                    <StrangeBadge mark={strangeOf(row)} />
                  </>
                ) : (
                  <Cell column={c} value={row[c] ?? null} row={row} />
                )}
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}

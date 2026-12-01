// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { ReactNode } from 'react';

/*
 * The wiring, not the pure logic.
 *
 * `queryWorkbench.test.ts` covers what can be decided without React: statement splitting, sorting,
 * formatting, storage. What it cannot cover is the part that actually broke — whether Run sends
 * what `splitStatements` designated, whether clicking a topic still destroys the tab you are
 * writing in, whether the detail panel closes when a sort invalidates the index it holds. Those
 * live in JSX, and no page in this repository had a component test before this one.
 *
 * Monaco is mocked away entirely: it is 4 MB of editor that jsdom cannot lay out, and none of the
 * behaviour under test needs a real one. The stub exposes just enough of the API the page calls —
 * a selection, a model with `getOffsetAt`, `executeEdits` — so the wiring runs for real.
 */

// ── Monaco stub ──────────────────────────────────────────────────────────────
/** Cursor offset the stubbed editor reports; a test moves it to target a statement. */
let cursorOffset = 0;
/** Selected range, or null. Offsets into the document. */
let selectionRange: { start: number; end: number } | null = null;
let currentValue = '';

const setCursor = (offset: number) => {
  cursorOffset = offset;
  selectionRange = null;
  cursorListeners.forEach(fn => fn({ selection: makeSelection() }));
};

let cursorListeners: ((e: { selection: ReturnType<typeof makeSelection> }) => void)[] = [];

/** Éditions soumises à Monaco depuis le montage — voir `executeEdits` dans le stub. */
let submittedEdits: { range: { _full?: boolean }; text: string }[] = [];
// The completion provider the page registers. The stub used to swallow it, so the provider never ran
// under test — which is how a reference to an undefined `model` reached main: the build failed on the
// type check while every Vitest case stayed green, and in the browser each keystroke threw.
type CompletionModel = { getWordUntilPosition: () => { startColumn: number; endColumn: number };
  getVersionId: () => number; getValue: () => string; uri: { toString: () => string } };
let completionProvider: { provideCompletionItems: (model: CompletionModel, position: { lineNumber: number; column: number })
  => { suggestions: { label: string }[] } } | null = null;

/** Poser une sélection, comme un glissement de souris dans l'éditeur. */
const setSelection = (start: number, end: number) => {
  selectionRange = { start, end };
  cursorListeners.forEach(fn => fn({ selection: makeSelection() }));
};

function offsetToPosition(text: string, offset: number) {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const before = text.slice(0, clamped);
  const line = before.split('\n').length;
  return { lineNumber: line, column: clamped - (before.lastIndexOf('\n') + 1) + 1 };
}

function makeSelection() {
  const start = selectionRange ? selectionRange.start : cursorOffset;
  const pos = offsetToPosition(currentValue, start);
  return {
    isEmpty: () => selectionRange === null,
    getPosition: () => ({ ...pos, _offset: start }),
    startLineNumber: pos.lineNumber,
    startColumn: pos.column,
  };
}

vi.mock('../monaco-setup', () => ({}));

vi.mock('@monaco-editor/react', () => {
  const Editor = ({ value, onChange, onMount }: {
    value: string;
    onChange: (v: string | undefined) => void;
    onMount: (editor: unknown, monaco: unknown) => void;
  }) => {
    currentValue = value;
    const editor = {
      getSelection: () => makeSelection(),
      getModel: () => ({
        getValueInRange: () => (selectionRange
          ? currentValue.slice(selectionRange.start, selectionRange.end)
          : ''),
        getOffsetAt: (p: { _offset?: number }) => p._offset ?? cursorOffset,
        getPositionAt: (offset: number) => offsetToPosition(currentValue, offset),
        // Marquée, pour que `executeEdits` reconnaisse un remplacement de tout le texte.
        getFullModelRange: () => ({ _full: true }),
        getValue: () => currentValue,
      }),
      onDidChangeCursorSelection: (fn: (e: { selection: ReturnType<typeof makeSelection> }) => void) => {
        cursorListeners.push(fn);
        return { dispose: () => {} };
      },
      addCommand: () => {},
      getAction: () => ({ run: () => {} }),
      // Le vrai Monaco applique l'édition puis notifie `onChange` ; l'assistant de fenêtrage passe
      // par là pour remplacer tout le texte, donc le stub doit en faire autant ou la page ne
      // verrait jamais le SQL posé. Les éditions sont retenues : c'est par elles, et non par la
      // valeur affichée, que se vérifie le passage par la pile d'annulation.
      executeEdits: (_source: string, edits: { range: { _full?: boolean }; text: string }[]) => {
        submittedEdits.push(...edits);
        const edit = edits[0];
        if (edit?.range?._full) onChange(edit.text);
      },
      focus: () => {},
      setPosition: () => {},
      revealPositionInCenter: () => {},
      revealPositionInCenterIfOutsideViewport: () => {},
    };
    // `onMount` runs once, like the real component's.
    queueMicrotask(() => onMount(editor, monacoStub));
    return (
      <textarea
        aria-label="SQL editor"
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    );
  };
  const monacoStub = {
    KeyMod: { CtrlCmd: 1, Shift: 2 },
    KeyCode: { Enter: 3, KeyF: 4 },
    MarkerSeverity: { Error: 8 },
    Range: class {},
    editor: { setModelMarkers: () => {} },
    languages: {
      registerCompletionItemProvider: (_language: string, provider: typeof completionProvider) => {
        completionProvider = provider;
        return { dispose: () => {} };
      },
      registerHoverProvider: () => ({ dispose: () => {} }),
      registerDocumentFormattingEditProvider: () => ({ dispose: () => {} }),
      CompletionItemKind: { Class: 1, Field: 2, Keyword: 3 },
    },
  };
  return { default: Editor, useMonaco: () => monacoStub };
});

// ── axios stub ───────────────────────────────────────────────────────────────
const get = vi.fn();
const post = vi.fn();
const del = vi.fn();
vi.mock('axios', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    delete: (...a: unknown[]) => del(...a),
    isCancel: () => false,
  },
}));

import QueryWorkbench from './QueryWorkbench';
import { ToastProvider } from '../components/Toast';
import { ConfirmProvider } from '../components/ui';

const CATALOGUE = {
  topics: ['demo.orders.1.received', 'internal.audit.history'],
  tables: [],
  health: true,
};

function renderPage(ui: ReactNode = <QueryWorkbench />) {
  const router = createMemoryRouter(
    [{ path: '/query', element: <ToastProvider><ConfirmProvider>{ui}</ConfirmProvider></ToastProvider> }],
    { initialEntries: ['/query'] },
  );
  return render(<RouterProvider router={router} />);
}

/** The editor textarea, once the page has settled. */
const editor = () => screen.getByLabelText('SQL editor') as HTMLTextAreaElement;

beforeEach(() => {
  localStorage.clear();
  cursorListeners = [];
  cursorOffset = 0;
  selectionRange = null;
  currentValue = '';
  submittedEdits = [];
  get.mockReset();
  post.mockReset();
  del.mockReset();
  del.mockResolvedValue({ data: { dropped: true, message: 'Table orders was dropped.' } });
  get.mockImplementation((url: string) => {
    if (url === '/api/query/init') return Promise.resolve({ data: CATALOGUE });
    return Promise.resolve({ data: {} });
  });
  post.mockResolvedValue({ data: { valid: true } });
});

afterEach(() => vi.restoreAllMocks());

describe('QueryWorkbench — the catalogue', () => {
  it('loads it on arrival, without waiting for the refresh button', async () => {
    renderPage();
    expect(await screen.findByText('demo.orders.1.received')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/api/query/init');
  });

  it('states why a list is empty instead of showing a bare zero', async () => {
    get.mockImplementation((url: string) => url === '/api/query/init'
      ? Promise.resolve({ data: { topics: [], tables: [], health: false, kafkaError: 'Connection to node -1 refused' } })
      : Promise.resolve({ data: {} }));
    renderPage();
    expect(await screen.findByText(/Connection to node -1 refused/)).toBeInTheDocument();
    expect(screen.getByText('Engine offline')).toBeInTheDocument();
  });

  it('offers starter queries built from the catalogue, skipping internal topics', async () => {
    renderPage();
    const starter = await screen.findByText('SELECT * FROM demo_orders_1_received LIMIT 50');
    expect(starter).toBeInTheDocument();
    expect(screen.queryByText(/internal_audit_history/)).not.toBeInTheDocument();
  });

  it('completes table names from the catalogue as the query is typed', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await waitFor(() => expect(completionProvider).not.toBeNull());
    const model: CompletionModel = {
      getWordUntilPosition: () => ({ startColumn: 15, endColumn: 19 }),
      getVersionId: () => 1,
      getValue: () => 'SELECT * FROM demo',
      uri: { toString: () => 'inmemory://tab-1' },
    };
    const { suggestions } = completionProvider!.provideCompletionItems(model, { lineNumber: 1, column: 19 });
    expect(suggestions.map(s => s.label)).toContain('demo_orders_1_received');
  });
});

/*
 * Les `CREATE TABLE` écrits ici sont rejoués au démarrage, donc redémarrer n'est plus le moyen de
 * vider le catalogue Flink. Ce geste rend cette issue — sans lui, le magasin ne saurait que
 * grossir, ce qui serait un défaut pire que celui qu'il corrige.
 */
describe('QueryWorkbench — dropping a table', () => {
  const withTable = (url: string) => (url === '/api/query/init'
    ? Promise.resolve({ data: { ...CATALOGUE, tables: ['orders'] } })
    : Promise.resolve({ data: {} }));

  it('asks first, since the definition exists nowhere else afterwards', async () => {
    get.mockImplementation(withTable);
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Show the columns of orders' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Drop table orders' }));

    expect(await screen.findByText('Drop orders?')).toBeInTheDocument();
    expect(del).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is declined', async () => {
    get.mockImplementation(withTable);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show the columns of orders' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Drop table orders' }));
    await screen.findByText('Drop orders?');

    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));

    await waitFor(() => expect(screen.queryByText('Drop orders?')).not.toBeInTheDocument());
    expect(del).not.toHaveBeenCalled();
  });

  it('drops it and reloads the catalogue', async () => {
    get.mockImplementation(withTable);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show the columns of orders' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Drop table orders' }));
    await screen.findByText('Drop orders?');

    await userEvent.click(screen.getByRole('button', { name: 'Drop table' }));

    await waitFor(() => expect(del).toHaveBeenCalledWith('/api/query/table/orders'));
    // Le catalogue est relu : la liste de gauche doit décrire ce que Flink a maintenant.
    await waitFor(() => expect(get.mock.calls.filter(c => c[0] === '/api/query/init').length)
      .toBeGreaterThan(1));
  });

  /*
   * « Il n'y avait rien de ce nom » est une réponse possible à une requête bien formée : l'annoncer
   * comme une suppression promettrait plus qu'il ne s'est produit — le piège pour lequel le bouton
   * Stop de cet éditeur avait déjà dû être corrigé.
   */
  it('says what the server actually did rather than assuming a 200 means dropped', async () => {
    get.mockImplementation(withTable);
    del.mockResolvedValue({ data: { dropped: false, message: 'No table named orders was registered or stored.' } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show the columns of orders' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Drop table orders' }));
    await screen.findByText('Drop orders?');

    await userEvent.click(screen.getByRole('button', { name: 'Drop table' }));

    expect(await screen.findByText('No table named orders was registered or stored.')).toBeInTheDocument();
  });
});

describe('QueryWorkbench — the sidebar lets a truncated name be read', () => {
  /*
   * La barre latérale est étroite et les noms sont `truncate` : sans `title`, un nom de topic
   * long est du texte que rien ne permet de lire. La liste des tables portait déjà la règle,
   * celle des topics avait été oubliée.
   */
  it('carries the whole topic name on the row you hover', async () => {
    renderPage();
    const row = await screen.findByRole('button', { name: 'SELECT from demo.orders.1.received' });
    expect(row).toHaveAttribute('title', 'demo.orders.1.received');
    // Le nom accessible reste celui de l'action : le `title` ne le double pas.
    expect(row).toHaveAccessibleName('SELECT from demo.orders.1.received');
    // Et il porte bien le nom entier, pas la version tronquée qui est à l'écran.
    expect(row).toHaveTextContent('demo.orders.1.received');
  });

  /*
   * Le `title` seul ne suffisait pas : il n'apparaît qu'à la souris, après le délai du
   * navigateur, et jamais au focus clavier — alors que la liste est tabulable. Le nom se déplie
   * donc sur place, et ce qui se casse en silence est l'appariement : un modificateur
   * `group-hover/name` sans `group/name` sur un ancêtre ne fait rien du tout, et rien à l'écran
   * ne le dirait. Les deux moitiés sont vérifiées ensemble, ici et pour les tables.
   */
  it('unfolds the name in place, on hover and on keyboard focus', async () => {
    renderPage();
    const row = await screen.findByRole('button', { name: 'SELECT from demo.orders.1.received' });
    const name = row.querySelector('span')!;

    expect(name).toHaveClass('truncate');
    expect(name.className).toContain('group-hover/name:whitespace-normal');
    expect(name.className).toContain('group-focus-within/name:whitespace-normal');
    expect(name.closest('.group\\/name')).not.toBeNull();
  });

  it('does the same for a Flink table and for the columns it unfolds', async () => {
    get.mockImplementation((url: string) => {
      if (url === '/api/query/init') return Promise.resolve({ data: { ...CATALOGUE, tables: ['orders'] } });
      if (url === '/api/query/schema/orders') {
        return Promise.resolve({ data: { shipping_address_city: 'STRING' } });
      }
      return Promise.resolve({ data: {} });
    });
    renderPage();
    const tableName = (await screen.findByTitle('orders')).querySelector('span')!;
    expect(tableName).toHaveTextContent('orders');
    expect(tableName.className).toContain('group-hover/name:whitespace-normal');
    expect(tableName.closest('.group\\/name')).not.toBeNull();

    // The chevron unfolds the columns; the name itself reads the table (SQL-EDITOR-AUDIT.md, X8).
    await userEvent.click(screen.getByRole('button', { name: 'Show the columns of orders' }));

    expect(await screen.findByTitle('shipping_address_city'))
      .toHaveTextContent('shipping_address_city');
  });
});

describe('QueryWorkbench — nothing silently replaces the tab you are writing in', () => {
  it('fills an empty tab when a topic is clicked', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'SELECT from demo.orders.1.received' }));
    await waitFor(() => expect(editor().value).toContain('demo_orders_1_received'));
    expect(screen.getAllByRole('tab')).toHaveLength(1);
  });

  it('opens a new tab instead, when the current one holds SQL', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1');

    await userEvent.click(screen.getByRole('button', { name: 'SELECT from demo.orders.1.received' }));

    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
    // The work in progress survived, in the tab it was written in.
    await userEvent.click(screen.getAllByRole('tab')[0]);
    await waitFor(() => expect(editor().value).toBe('SELECT 1'));
  });
});

// SQL-EDITOR-AUDIT.md, X2: opening a topic is asking to see it, so it runs.
describe('QueryWorkbench — a topic click and a starter card run what they write', () => {
  const runs = () => post.mock.calls.filter(c => c[0] === '/api/query/run-sync');
  beforeEach(() => post.mockImplementation((url: string) => (url === '/api/query/validate'
    ? Promise.resolve({ data: { valid: true } })
    : Promise.resolve({ data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT', warnings: [] } }))));

  it('runs the SELECT a topic click writes, in the tab it opened', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'SELECT from demo.orders.1.received' }));
    await waitFor(() => expect(runs()).toHaveLength(1));
    expect(runs()[0][1]).toMatchObject({ sql: expect.stringContaining('demo_orders_1_received') });
  });

  it('runs a starter card', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('SELECT * FROM demo_orders_1_received LIMIT 50'));
    await waitFor(() => expect(runs()).toHaveLength(1));
  });
});

// SQL-EDITOR-AUDIT.md, X1: each tab keeps its own answer.
describe('QueryWorkbench — a result belongs to its tab', () => {
  it('shows nothing in a new tab, an error only in its own tab, and the first tab\'s rows on return', async () => {
    post.mockImplementation((url: string, body: { sql?: string }) => {
      if (url === '/api/query/validate') return Promise.resolve({ data: { valid: true } });
      return Promise.resolve({ data: body.sql?.includes('broken')
        ? { columns: [], rows: [], error: 'Object not found: broken', engine: null, warnings: [] }
        : { columns: ['id'], rows: [{ id: 'ROW-ONE' }], error: null, engine: 'FLINK', warnings: [] } });
    });
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText('ROW-ONE')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New tab' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText('ROW-ONE')).not.toBeInTheDocument());

    await userEvent.type(editor(), 'SELECT * FROM broken');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findAllByText(/broken/)).not.toHaveLength(0);

    await userEvent.click(screen.getAllByRole('tab')[0]);
    expect(await screen.findByText('ROW-ONE')).toBeInTheDocument();
    expect(screen.queryByText(/Object not found/)).not.toBeInTheDocument();
  });
});

describe('QueryWorkbench — the editor reads, and says so', () => {
  /*
   * Le mode « Flink job » a été retiré : il ne fonctionnait pas. Ce qu'il faut garantir tient en
   * deux faits — il n'y a plus de sélecteur de mode à trouver, et un INSERT collé dans l'onglet
   * est refusé *avec sa raison* plutôt que posté à un endpoint qui ne mène nulle part.
   */
  it('offers no execution mode to choose from', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');

    expect(screen.queryByRole('button', { name: 'Flink job' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Execution mode' })).not.toBeInTheDocument();
  });

  it('poses a bounded read on the sidebar click, whatever the table', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');

    await userEvent.click(screen.getByRole('button', { name: 'SELECT from demo.orders.1.received' }));

    await waitFor(() => expect(editor().value).toBe('SELECT * FROM demo_orders_1_received LIMIT 50'));
  });

  it('refuses an INSERT with its reason, and posts it nowhere', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('INSERT INTO x SELECT * FROM demo_orders_1_received');
    setCursor(0);

    await userEvent.click(screen.getByRole('button', { name: /Run query|Run statement/ }));

    expect(await screen.findByText('INSERT INTO is not run by the SQL editor')).toBeInTheDocument();
    expect(post.mock.calls.some(c => c[0] === '/api/query/jobs')).toBe(false);
    expect(post.mock.calls.some(c => c[0] === '/api/query/run-sync')).toBe(false);
  });
});

describe('QueryWorkbench — what Run sends', () => {
  const runSync = () => post.mock.calls.find(c => c[0] === '/api/query/run-sync');

  beforeEach(() => {
    post.mockImplementation((url: string) => url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT' } }));
  });

  it('reads the latest records by default, and Flink from the beginning or over the whole topic on request', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT * FROM orders');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    // Par défaut, les derniers enregistrements : un mode nommé, sans imposer de moteur (X3).
    expect(runSync()![1]).toMatchObject({ flinkOnly: false, directRead: false,
      boundedSnapshot: false, readMode: 'latest-offset' });

    post.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'From the beginning' }));
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    expect(runSync()![1]).toMatchObject({ flinkOnly: true, directRead: false,
      boundedSnapshot: false, readMode: null });

    post.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Whole topic' }));
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    expect(runSync()![1]).toMatchObject({ flinkOnly: true, directRead: false,
      boundedSnapshot: true, readMode: null });
  });

  it('sends the whole tab when it holds one statement', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM t');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    expect((runSync()![1] as { sql: string }).sql).toBe('SELECT 1 FROM t');
  });

  it('sends only the statement the cursor is in', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    const sql = 'SELECT 1 FROM a;\nSELECT 2 FROM b;';
    await userEvent.clear(editor());
    await userEvent.paste(sql);
    // Cursor inside the second statement.
    setCursor(sql.indexOf('SELECT 2') + 2);

    await userEvent.click(await screen.findByRole('button', { name: /Run statement/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    expect((runSync()![1] as { sql: string }).sql).toBe('SELECT 2 FROM b');
  });

  it('says which statement it will run, before it is pressed', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('SELECT 1 FROM a;\nSELECT 2 FROM b;');
    setCursor(0);
    expect(await screen.findByText('Statement 1/2')).toBeInTheDocument();
  });

  it('carries the row cap that the result is then judged against', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(() => expect(runSync()).toBeTruthy());
    expect((runSync()![1] as { maxRows: number }).maxRows).toBe(50);
  });
});

describe('QueryWorkbench — running every statement', () => {
  beforeEach(() => {
    post.mockImplementation((url: string) => url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT' } }));
  });

  const sentSql = () => post.mock.calls
    .filter(c => c[0] === '/api/query/run-sync')
    .map(c => (c[1] as { sql: string }).sql);

  it('runs them in order', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('SELECT 1 FROM a;\nSELECT 2 FROM b;');
    setCursor(0);

    await userEvent.click(await screen.findByRole('button', { name: /Run all/ }));
    await waitFor(() => expect(sentSql()).toEqual(['SELECT 1 FROM a', 'SELECT 2 FROM b']));
  });

  it('stops at the first failure, and says the rest never ran', async () => {
    post.mockImplementation((url: string, body: unknown) => {
      if (url === '/api/query/validate') return Promise.resolve({ data: { valid: true } });
      const { sql } = body as { sql: string };
      return Promise.resolve(sql.includes('FROM a')
        ? { data: { columns: [], rows: [], error: "Object 'a' not found" } }
        : { data: { columns: ['id'], rows: [], error: null } });
    });
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('SELECT 1 FROM a;\nSELECT 2 FROM b;');
    setCursor(0);

    await userEvent.click(await screen.findByRole('button', { name: /Run all/ }));
    await waitFor(() => expect(sentSql()).toEqual(['SELECT 1 FROM a']));
    expect(await screen.findByText(/Failed at statement 1 of 2 — 1 never run/)).toBeInTheDocument();
    // « Jamais exécutée » et « réussie sans lignes » sont deux réponses différentes.
    expect(screen.getByRole('button', { name: 'Statement 2, skipped' })).toBeInTheDocument();
  });

  it('is not offered for a single statement', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1');
    expect(screen.queryByRole('button', { name: /Run all/ })).not.toBeInTheDocument();
  });
});

describe('QueryWorkbench — a batch keeps what every statement gave', () => {
  /** Une réponse par instruction, pour distinguer les résultats dans la grille. */
  const perStatement = () => post.mockImplementation((url: string, body: unknown) => {
    if (url === '/api/query/validate') return Promise.resolve({ data: { valid: true } });
    const { sql } = body as { sql: string };
    const tag = sql.includes('FROM a') ? 'from-a' : 'from-b';
    return Promise.resolve({
      data: { columns: ['tag'], rows: [{ tag }], error: null, engine: 'KAFKA_DIRECT', warnings: [] },
    });
  });

  const runTwo = async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('SELECT 1 FROM a;\nSELECT 2 FROM b;');
    setCursor(0);
    await userEvent.click(await screen.findByRole('button', { name: /Run all/ }));
  };

  /*
   * Le lot n'affichait que le résultat de la **dernière** instruction : les autres ne laissaient
   * ni lignes, ni durée, ni moteur, ni la preuve qu'elles avaient tourné.
   */
  it('lists one entry per statement, with what it gave', async () => {
    perStatement();
    await runTwo();
    expect(await screen.findByRole('button', { name: 'Statement 1, ok' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Statement 2, ok' })).toBeInTheDocument();
    expect(screen.getByText(/2 statements · 2 ok/)).toBeInTheDocument();
  });

  it('brings an earlier statement’s rows back into the grid', async () => {
    perStatement();
    await runTwo();
    // La grille montre la dernière, comme avant.
    expect(await screen.findByText('from-b')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Statement 1, ok' }));

    expect(await screen.findByText('from-a')).toBeInTheDocument();
    expect(screen.queryByText('from-b')).not.toBeInTheDocument();
  });

  it('leaves no batch behind when a single statement is run', async () => {
    perStatement();
    await runTwo();
    await screen.findByRole('button', { name: 'Statement 1, ok' });

    setCursor(0);
    await userEvent.click(screen.getByRole('button', { name: /Run statement/ }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Statement 1, ok' })).not.toBeInTheDocument());
  });
});

describe('QueryWorkbench — Stop stops the batch', () => {
  /*
   * Stop n'abandonnait qu'une requête HTTP. Entre deux instructions il n'y en a aucune en vol, et
   * la boucle enchaînait ; l'arrêt était par ailleurs annoncé en rouge comme un échec.
   */
  it('marks the statements it never reached, and does not call the stop a failure', async () => {
    let release = () => {};
    post.mockImplementation((url: string) => {
      if (url === '/api/query/validate') return Promise.resolve({ data: { valid: true } });
      if (url === '/api/query/run-sync') {
        return new Promise(resolve => {
          release = () => resolve({
            data: { columns: ['id'], rows: [], error: null, engine: 'KAFKA_DIRECT', warnings: [] },
          });
        });
      }
      return Promise.resolve({ data: { cancelled: false, outcome: 'NO_ACTIVE_JOB' } });
    });

    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('SELECT 1 FROM a;\nSELECT 2 FROM b;');
    setCursor(0);
    await userEvent.click(await screen.findByRole('button', { name: /Run all/ }));
    await screen.findByRole('button', { name: 'Statement 1, running' });

    await userEvent.click(screen.getByRole('button', { name: /Stop/ }));
    release();

    expect(await screen.findByText(/Stopped after statement 1 of 2 — 1 never run/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Statement 2, skipped' })).toBeInTheDocument();
    // La seconde n'est jamais partie.
    expect(post.mock.calls.filter(c => c[0] === '/api/query/run-sync')).toHaveLength(1);
  });
});

describe('QueryWorkbench — a selection that holds several statements', () => {
  beforeEach(() => {
    post.mockImplementation((url: string) => url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT' } }));
  });

  const sentSql = () => post.mock.calls
    .filter(c => c[0] === '/api/query/run-sync')
    .map(c => (c[1] as { sql: string }).sql);

  /*
   * Sélectionner deux requêtes et les lancer est un geste ordinaire ; la sélection partait
   * auparavant en une seule requête, que le planner rejetait sur le `;`.
   */
  it('runs them one after another, not as one query', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    const sql = 'SELECT 1 FROM a;\nSELECT 2 FROM b;';
    await userEvent.clear(editor());
    await userEvent.paste(sql);
    setSelection(0, sql.length);

    await userEvent.click(await screen.findByRole('button', { name: /Run selection/ }));

    await waitFor(() => expect(sentSql()).toEqual(['SELECT 1 FROM a', 'SELECT 2 FROM b']));
  });

  it('still sends a sub-expression verbatim', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    const sql = 'SELECT 1 FROM a WHERE x = 2';
    await userEvent.clear(editor());
    await userEvent.paste(sql);
    setSelection(0, 'SELECT 1 FROM a'.length);

    await userEvent.click(await screen.findByRole('button', { name: /Run selection/ }));

    await waitFor(() => expect(sentSql()).toEqual(['SELECT 1 FROM a']));
  });
});

describe('QueryWorkbench — a tab with nothing to run', () => {
  it('says so instead of sending an empty query to the engine', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.paste('-- just a note');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    expect(await screen.findByText('Nothing to run')).toBeInTheDocument();
    expect(post.mock.calls.filter(c => c[0] === '/api/query/run-sync')).toHaveLength(0);
  });
});

describe('QueryWorkbench — a closed tab can be reopened', () => {
  /*
   * Fermer demandait confirmation quand il y avait quelque chose à perdre — la moitié bon marché
   * du problème. Le texte d'un onglet n'existe nulle part ailleurs, et il n'y avait aucun retour.
   */
  it('offers to reopen the tab that was just closed, with its SQL', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');
    // Un second onglet : le dernier onglet ne se ferme pas.
    await userEvent.click(screen.getByRole('button', { name: 'New tab' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));

    // Le premier onglet : celui qui porte le SQL.
    await userEvent.click(screen.getAllByRole('button', { name: /^Close / })[0]);
    // Le SQL en cours vaut une confirmation avant de disparaître.
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(1));

    await userEvent.click(await screen.findByRole('button', { name: /^Reopen / }));

    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
    expect(editor().value).toBe('SELECT 1 FROM a');
  });

  it('offers nothing while no tab has been closed', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    expect(screen.queryByRole('button', { name: /^Reopen / })).not.toBeInTheDocument();
  });
});

describe('QueryWorkbench — the window assistant', () => {
  // Folded by default since SQL-EDITOR-AUDIT.md X6; these cases are about the assistant itself.
  beforeEach(() => localStorage.setItem('kse:query-layout', JSON.stringify({ splitPercent: 55, sidebarWidth: 288, assistantOpen: true })));

  /** Le bouton de l'assistant, une fois la page posée. */
  const applyButton = () => screen.getByRole('button', { name: 'Replace editor content' });

  it('writes the window query straight into an empty tab, asking nothing', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');

    await userEvent.click(applyButton());

    await waitFor(() => expect(editor().value).toContain('TUMBLE'));
    // Rien à perdre : la confirmation ne doit pas se mettre en travers d'un onglet vide.
    expect(screen.queryByText('Replace the editor content?')).not.toBeInTheDocument();
  });

  it('names the Flink table, not the dotted topic', async () => {
    // `resolveScope` résout vers la clé du catalogue — pour un topic, le nom pointé. Écrit tel
    // quel dans la requête, `demo.orders.1.received` est lu par Flink comme un identifiant en
    // quatre parties et ne résout rien : la table est enregistrée sous `demo_orders_1_received`.
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT * FROM demo_orders_1_received');

    // Le panneau nomme la table qu'il va viser, et c'est la même que celle du SQL.
    expect(screen.getByText('demo_orders_1_received')).toBeInTheDocument();

    await userEvent.click(applyButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(editor().value).toContain('TUMBLE'));
    expect(editor().value).toContain('demo_orders_1_received');
    expect(editor().value).not.toContain('demo.orders.1.received');
  });

  it('asks before overwriting a tab that holds SQL, and keeps it when the answer is no', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');

    await userEvent.click(applyButton());

    expect(await screen.findByText('Replace the editor content?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Le refus est un refus : la requête en cours d'écriture est intacte.
    expect(editor().value).toBe('SELECT 1 FROM a');
  });

  /*
   * L'annulation promise par le dialogue et par le toast n'existe que parce que le remplacement
   * passe par l'API d'édition de Monaco : écrire la valeur depuis React appelle `model.setValue()`,
   * qui vide la pile d'annulation. jsdom ne peut pas exercer un vrai ⌘Z, mais il peut vérifier
   * l'invariant dont il dépend — sans quoi une « simplification » en `updateSql(text)` laisserait
   * toute cette suite au vert en supprimant l'échappatoire que l'écran annonce.
   */
  it('poses the query through the undo stack, not by setting the value', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');

    await userEvent.click(applyButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(editor().value).toContain('TUMBLE'));

    const replacement = submittedEdits.filter(e => e.range._full);
    expect(replacement).toHaveLength(1);
    expect(replacement[0].text).toContain('TUMBLE');
  });

  it('replaces the whole tab once the replacement is confirmed', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');

    await userEvent.click(applyButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Replace' }));

    // Remplacement, pas insertion : rien de l'ancien texte ne survit dans l'onglet.
    await waitFor(() => expect(editor().value).toContain('TUMBLE'));
    expect(editor().value).not.toContain('SELECT 1 FROM a');
  });
});

describe('QueryWorkbench — sharing by link', () => {
  it('reopens a query whose SQL contains a percent sign', async () => {
    // The double-decode this replaced threw URIError inside a useState initializer, so the page
    // did not mount at all — on the most ordinary predicate an exploration tool has.
    const sql = "SELECT * FROM t WHERE name LIKE '%foo%'";
    const router = createMemoryRouter(
      [{ path: '/query', element: <ToastProvider><ConfirmProvider><QueryWorkbench /></ConfirmProvider></ToastProvider> }],
      { initialEntries: [`/query?sql=${encodeURIComponent(sql)}`] },
    );
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(editor().value).toBe(sql));
  });
});

describe('QueryWorkbench — the results grid', () => {
  const RESULT = {
    columns: ['customerId', 'note'],
    rows: [{ customerId: 'C1', note: null }, { customerId: 'C2', note: '' }],
    error: null,
    engine: 'KAFKA_DIRECT',
  };

  beforeEach(async () => {
    post.mockImplementation((url: string) => url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: RESULT }));
  });

  const runAndWait = async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    return screen.findByRole('columnheader', { name: /customerId/ });
  };

  it('shows the column name as the engine spelled it', async () => {
    const header = await runAndWait();
    // Not `CUSTOMERID`: the header is data, and the identifier has to stay retypable.
    expect(header).toHaveTextContent('customerId');
  });

  it('distinguishes a NULL from an empty string', async () => {
    await runAndWait();
    expect(screen.getByText('NULL')).toBeInTheDocument();
  });

  it('opens the row beside the grid on a cell click, and closes it on a sort', async () => {
    await runAndWait();
    await userEvent.click(screen.getByText('C1'));

    const detail = await screen.findByRole('complementary', { name: 'Row detail' });
    expect(within(detail).getByText('customerId')).toBeInTheDocument();

    // Sorting reorders the rows, so the index the panel holds no longer designates the same one.
    // Scoped to the header: the detail panel carries a "Copy customerId" button of its own.
    const header = screen.getByRole('columnheader', { name: /customerId/ });
    await userEvent.click(within(header).getByRole('button'));
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Row detail' })).not.toBeInTheDocument());
  });
});

describe('QueryWorkbench — history', () => {
  it('records a failed query, which is the one worth reopening', async () => {
    post.mockImplementation((url: string) => url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: [], rows: [], error: "Object 'nope' not found" } }));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT * FROM nope');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('kse:query-history') ?? '[]');
      expect(stored[0]).toMatchObject({ sql: 'SELECT * FROM nope', ok: false });
    });
  });
});

/*
 * Le mode Job du SQL editor a été retiré : il ne fonctionnait pas, et un geste dont la seule issue
 * possible est un échec vaut moins que pas de geste. Les deux cas qui vivaient ici décrivaient ce
 * mode — un bouton « Flink job », un `POST /api/query/jobs` — et ils sont partis avec lui.
 *
 * Ce qui les remplace est la règle qui leur survit : l'éditeur lit, donc il refuse un INSERT, et
 * le refus **nomme sa cause**. Sans ce garde, l'instruction partirait au moteur pour se voir
 * répondre par la whitelist, qui se lit comme une restriction de sécurité plutôt que comme la
 * forme de cet écran.
 */
describe('QueryWorkbench — an INSERT is refused with its cause', () => {
  it('names why the editor does not run it, and sends nothing to the engine', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: [], rows: [] } })));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.clear(editor());
    await userEvent.type(editor(), 'INSERT INTO sink SELECT id FROM demo_orders_1_received');
    await userEvent.click(screen.getByRole('button', { name: /Run query|Run statement/ }));

    expect(await screen.findByText('INSERT INTO is not run by the SQL editor')).toBeInTheDocument();
    // Le refus est côté navigateur : rien n'a été soumis, pas même la pré-validation.
    expect(post).not.toHaveBeenCalledWith(
      '/api/query/run-sync', expect.anything(), expect.anything());
  });
});

/*
 * Le pré-vol `/api/query/validate` est un aller-retour HTTP, et le serveur en fait une passe
 * complète du planner Flink sous le verrou de lecture du runtime. Tant que l'écran ne passait en
 * « exécution » qu'*après* lui, cette attente était un trou dans la garde contre deux exécutions
 * simultanées — celle-là même que `executingRef` avait été introduit pour fermer.
 */
describe('QueryWorkbench — the pre-flight is part of the run', () => {
  /** Un pré-vol qu'on relâche à la main, pour tenir l'écran dans cette fenêtre. */
  const pendingPreflight = () => {
    let release: (v: unknown) => void = () => {};
    post.mockImplementation((url: string) => {
      if (url === '/api/query/validate') return new Promise(resolve => { release = resolve; });
      return Promise.resolve({
        data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT' },
      });
    });
    return { release: () => release({ data: { valid: true } }) };
  };

  it('says it is running while the pre-flight is in flight, and refuses a second start', async () => {
    const preflight = pendingPreflight();
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM t');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    const running = await screen.findByRole('button', { name: /Running…/ });
    expect(running).toBeDisabled();
    // Un second geste pendant l'attente ne repart pas : ni un second pré-vol, ni une requête.
    await userEvent.click(running);
    expect(post.mock.calls.filter(c => c[0] === '/api/query/validate')).toHaveLength(1);

    preflight.release();
    await waitFor(() =>
      expect(post.mock.calls.filter(c => c[0] === '/api/query/run-sync')).toHaveLength(1));
  });

  it('offers Stop while the pre-flight is in flight', async () => {
    pendingPreflight();
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM t');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByRole('button', { name: /Stop/ })).toBeInTheDocument();
  });

  /*
   * Les positions du moteur sont relatives au fragment envoyé : `resolveOrigin` les ramène dans le
   * repère du document en y retrouvant le SQL qui a tourné. Un refus pré-vol n'en désignait aucun,
   * donc l'origine valait `null` et la position était **retirée** — sur la seule erreur qui en
   * porte toujours une.
   */
  it('keeps the position of a syntax error caught before execution', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({
        data: { valid: false, error: 'SQL parse failed. Encountered "FROM" at line 1, column 8.' },
      })
      : Promise.resolve({ data: { columns: [], rows: [], error: null } })));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT FROM t');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    expect(await screen.findByText('Syntax error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Jump to line 1:8/ })).toBeInTheDocument();
    expect(post.mock.calls.some(c => c[0] === '/api/query/run-sync')).toBe(false);
  });
});

/*
 * Quel moteur a répondu est décidé requête par requête : la réponse n'existe pas avant le
 * résultat. La puce l'affirmait quand même — `results?.engine ?? 'Kafka Direct'` — donc pendant
 * l'exécution et sur une erreur qui ne porte aucun moteur.
 */
describe('QueryWorkbench — the engine badge', () => {
  it('names no engine on a result that carries none', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: [], rows: [], error: "Object 'a' not found", engine: null } })));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    expect(await screen.findByText(/Unknown table/)).toBeInTheDocument();
    expect(screen.queryByText('KAFKA_DIRECT')).not.toBeInTheDocument();
  });

  it('names the engine the result reports', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'FLINK' } })));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT 1 FROM a');

    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText('FLINK')).toBeInTheDocument();
  });
});

/*
 * La passe d'accessibilité avait converti les tables et les topics en vrais boutons et laissé la
 * troisième liste de la même colonne en `<div onClick>` : rouvrir une requête sauvegardée restait
 * impossible sans souris.
 */
describe('QueryWorkbench — saved queries', () => {
  it('opens one from the keyboard', async () => {
    localStorage.setItem('kse:saved-queries', JSON.stringify(
      [{ id: 's1', name: 'Daily count', sql: 'SELECT COUNT(*) AS metric_value FROM t', savedAt: 0 }]));
    renderPage();
    await screen.findByText('demo.orders.1.received');

    const entry = await screen.findByRole('button', { name: 'Open the saved query Daily count' });
    await userEvent.click(entry);

    await waitFor(() => expect(editor().value).toBe('SELECT COUNT(*) AS metric_value FROM t'));
  });
});

/*
 * Le lecteur direct choisi explicitement n'est pas un repli, et le backend a cessé de le
 * dire dans `warnings` : la phrase y était ouverte par « This query fell back… », donc le bandeau
 * jaune « Engine caveat » s'affichait sur *chaque* requête tant que « Offset » restait sur
 * « Latest ». La raison se lit maintenant sur la pastille du moteur, qui n'a pas le ton d'une
 * alerte et ne prétend pas qu'une panne a eu lieu.
 */
describe('QueryWorkbench — the engine badge says why the direct reader answered', () => {
  const directResult = () => post.mockImplementation((url: string) => (url === '/api/query/validate'
    ? Promise.resolve({ data: { valid: true } })
    : Promise.resolve({
      data: { columns: ['id'], rows: [{ id: 'A' }], error: null, engine: 'KAFKA_DIRECT', warnings: [] },
    })));

  const run = async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.click(screen.getByRole('button', { name: 'From the beginning' }));
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    return screen.findByText('KAFKA_DIRECT');
  };

  it('names the read mode when Latest is what routed the query', async () => {
    directResult();
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await screen.findByText('KAFKA_DIRECT');

    expect(screen.getByText(/Latest samples per-partition tails/)).toBeInTheDocument();
    // Et surtout : aucun bandeau d'avertissement sur une requête où rien n'a échoué.
    expect(screen.queryByText(/Engine caveat/)).not.toBeInTheDocument();
  });

  it('stays silent about it on an Earliest run the reader answered anyway', async () => {
    directResult();
    await run();

    expect(screen.queryByText(/Latest samples per-partition tails/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Engine caveat/)).not.toBeInTheDocument();
  });
});

describe('QueryWorkbench — bounded scan evidence', () => {
  it('shows captured partition cursors even without a separate scanInfo string', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: {
          columns: ['n'], rows: [{ n: 3 }], error: null, engine: 'KAFKA_DIRECT',
          scanCoverage: { topic: 't', recordsFetched: 3, scanCeiling: 10, status: 'COMPLETE',
            partitions: [{ partition: 0, firstOffset: 4, lastOffset: 6 }],
            boundaries: [{ partition: 0, startOffset: 4, endOffsetExclusive: 7, nextOffset: 7 }] },
        } } )));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT COUNT(*) AS n FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText(/Captured slice \(end exclusive\): partition 0: \[4, 7\), next 7/))
      .toBeInTheDocument();
  });

  it('labels a completed Flink changelog and a capped one distinctly', async () => {
    let capped = false;
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } })
      : Promise.resolve({ data: {
          columns: ['n'], rows: [{ n: 3 }], error: null, engine: 'FLINK',
          changelog: { rowsReturned: 1, corrections: 1, retractions: 0,
            capReached: capped, sourceCompleted: !capped },
        } })));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT COUNT(*) AS n FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText(/source completed; final updates collected/)).toBeInTheDocument();

    capped = true;
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText(/row cap reached; final updates are not guaranteed/)).toBeInTheDocument();
  });
});

describe('QueryWorkbench — the assistant', () => {
  const STATUS = { enabled: true, problem: null, provider: 'llama.cpp', model: 'gemma-4-e2b-it', localDeployment: true, baseUrl: null, requestTimeoutSeconds: 60, promptCharBudget: 12000, contextWindowTokens: 0, providerCode: 'LLAMA_CPP', dataRetentionRefused: false };
  const PROPOSAL = {
    status: 'OK', sql: 'SELECT status FROM demo_orders LIMIT 100', explanation: 'Lists statuses.',
    missing: null, validated: true, validationError: null, repairRounds: 0,
    tablesConsidered: ['demo_orders'], tablesOmitted: [], model: 'gemma-4-e2b-it', usage: null,
    durationMs: 1200, error: null,
  };
  const withStatus = (status: unknown) => get.mockImplementation((url: string) => {
    if (url === '/api/query/init') return Promise.resolve({ data: CATALOGUE });
    if (url === '/api/assistant/status') return Promise.resolve({ data: status });
    return Promise.resolve({ data: {} });
  });
  const assistantCall = () => post.mock.calls.find(c => c[0] === '/api/assistant/sql');

  it('is absent while the server does not say it can answer', async () => {
    withStatus({ ...STATUS, enabled: false, problem: 'The assistant is off' });
    renderPage();
    await screen.findByText('demo.orders.1.received');
    expect(screen.queryByLabelText('Question for the SQL assistant')).not.toBeInTheDocument();
  });

  it('opens a proposal in a new tab with its status, and never runs it', async () => {
    withStatus(STATUS);
    post.mockImplementation((url: string) => url === '/api/assistant/sql'
      ? Promise.resolve({ data: PROPOSAL })
      : Promise.resolve({ data: { valid: true } }));
    renderPage();

    await userEvent.type(await screen.findByLabelText('Question for the SQL assistant'), 'statuses of orders');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('Accepted by the planner')).toBeInTheDocument();
    expect(assistantCall()![1]).toMatchObject({ mode: 'GENERATE', question: 'statuses of orders' });
    await userEvent.click(screen.getByRole('button', { name: /Open in a new tab/ }));
    await waitFor(() => expect(editor().value).toContain('SELECT status FROM demo_orders LIMIT 100'));
    expect(editor().value).toContain('-- Asked: statuses of orders');
    expect(post.mock.calls.some(c => c[0] === '/api/query/run-sync')).toBe(false);
  });

  it('offers a fix for a refused statement and sends the planner its own message', async () => {
    withStatus(STATUS);
    post.mockImplementation((url: string) => {
      if (url === '/api/query/validate') {
        return Promise.resolve({ data: { valid: false, error: 'SQL parse failed. Encountered "FROM" at line 1, column 11.' } });
      }
      if (url === '/api/assistant/sql') {
        return Promise.resolve({ data: { ...PROPOSAL, sql: 'SELECT a FROM t', validated: false, validationError: "Object 't' not found" } });
      }
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT a, FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));

    await userEvent.click(await screen.findByRole('button', { name: /Suggest a fix/ }));

    expect(assistantCall()![1]).toMatchObject({ mode: 'FIX', sql: 'SELECT a, FROM t' });
    expect((assistantCall()![1] as { error: string }).error).toContain('line 1, column 11');
    expect(await screen.findByText('Not validated')).toBeInTheDocument();
    expect(screen.getByText("Object 't' not found")).toBeInTheDocument();
    expect(screen.getByText('Before')).toBeInTheDocument();
  });
});

// SQL-EDITOR-AUDIT.md, third pass, X4-X10.
describe('QueryWorkbench — the run loop is simple and says what it is doing', () => {
  const ROWS = { columns: ['id'], rows: [{ id: 'FIRST-ROW' }], error: null, engine: 'FLINK', warnings: [] };
  const answer = (data: unknown) => post.mockImplementation((url: string) => (url === '/api/query/validate'
    ? Promise.resolve({ data: { valid: true } }) : Promise.resolve({ data })));
  const runs = () => post.mock.calls.filter(c => c[0] === '/api/query/run-sync');

  it('X4: keeps the previous rows while a re-run is in flight, and says it is running', async () => {
    answer(ROWS);
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText('FIRST-ROW')).toBeInTheDocument();

    let release!: (v: unknown) => void;
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } }) : new Promise(r => { release = r; })));
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await waitFor(async () => expect((await screen.findAllByRole('status'))
      .some(el => /Running \d/.test(el.textContent ?? ''))).toBe(true));
    expect(screen.getByText('FIRST-ROW')).toBeInTheDocument();
    release({ data: ROWS });
  });

  it('X4: shows a waiting state, not "No results yet", on a first run', async () => {
    post.mockImplementation((url: string) => (url === '/api/query/validate'
      ? Promise.resolve({ data: { valid: true } }) : new Promise(() => {})));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText('Waiting for the first rows')).toBeInTheDocument();
    expect(screen.queryByText('No results yet')).not.toBeInTheDocument();
  });

  it('X5: runs on Ctrl+Enter from anywhere on the page, not only in the editor', async () => {
    answer(ROWS);
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(runs()).toHaveLength(1));
  });

  it('X6: shows the starter queries as the empty state of an empty tab', async () => {
    renderPage();
    expect(await screen.findByText('SELECT * FROM demo_orders_1_received LIMIT 50')).toBeInTheDocument();
    expect(screen.queryByText('No results yet')).not.toBeInTheDocument();
  });

  it('X7: marks the rows stale when Read changes, not only when the SQL does', async () => {
    answer(ROWS);
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT id FROM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    await screen.findByText('FIRST-ROW');
    expect(screen.queryByText(/Stale/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Whole topic' }));
    expect(await screen.findByText(/Stale/)).toBeInTheDocument();
  });

  it('X8: filters the topics', async () => {
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter tables and topics' }), 'nothing-like-it');
    expect(screen.queryByText('demo.orders.1.received')).not.toBeInTheDocument();
    expect(screen.getByText(/No topic matches/)).toBeInTheDocument();
  });

  it('X9: says what the engine said, and no row count, on an error', async () => {
    answer({ columns: [], rows: [], engine: null, warnings: [],
      error: 'SQL Validation Error: SQL parse failed. Encountered "FORM" at line 1, column 10.' });
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.type(editor(), 'SELECT * FORM t');
    await userEvent.click(screen.getByRole('button', { name: /Run query/ }));
    expect(await screen.findByText(/Encountered "FORM" at line 1, column 10/)).toBeInTheDocument();
    // The toolbar keeps its "Rows" cap selector; the result header shows no count.
    expect(screen.queryByText((_, el) => el?.tagName === 'SPAN' && /^Rows\s*\d/.test(el.textContent ?? ''))).toBeNull();
  });

  it('X10: searches the history', async () => {
    localStorage.setItem('kse:query-history', JSON.stringify([
      { sql: 'SELECT a FROM orders', ts: 2 }, { sql: 'SELECT b FROM payments', ts: 1 }]));
    renderPage();
    await screen.findByText('demo.orders.1.received');
    await userEvent.click(screen.getByRole('button', { name: 'Query history' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the history' }), 'payments');
    expect(screen.getByText('SELECT b FROM payments')).toBeInTheDocument();
    expect(screen.queryByText('SELECT a FROM orders')).not.toBeInTheDocument();
  });
});

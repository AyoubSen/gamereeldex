/**
 * jsdom has no IndexedDB, and `idb-keyval` opens a database at module scope —
 * so without this the store cannot even be imported under test. `fake-indexeddb`
 * gives a real in-memory implementation rather than a stub, which means the
 * persistence path under test is the one that ships.
 */
import 'fake-indexeddb/auto'

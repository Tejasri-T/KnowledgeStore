import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const projectRequire = createRequire(path.join(ROOT, 'package.json'));
const moduleCache = new Map();

function resolveModuleFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, 'index.ts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  throw new Error(`Cannot resolve module: ${basePath}`);
}

const secureStoreMemory = new Map();

const mocks = {
  'expo-sqlite': {},
  'expo-crypto': {
    randomUUID: () => globalThis.crypto.randomUUID(),
  },
  'expo-secure-store': {
    getItemAsync: async (key) => secureStoreMemory.get(key) ?? null,
    setItemAsync: async (key, value) => {
      secureStoreMemory.set(key, value);
    },
    deleteItemAsync: async (key) => {
      secureStoreMemory.delete(key);
    },
  },
  'expo-network': {
    getNetworkStateAsync: async () => ({
      isConnected: true,
      isInternetReachable: true,
    }),
    addNetworkStateListener: () => ({ remove: () => {} }),
  },
  'react-native': {
    Platform: { OS: 'ios' },
    AppState: {
      currentState: 'active',
      addEventListener: () => ({ remove: () => {} }),
    },
  },
};

function loadTs(filePath) {
  const resolved = path.resolve(resolveModuleFile(filePath));
  if (moduleCache.has(resolved)) {
    return moduleCache.get(resolved).exports;
  }

  const source = fs.readFileSync(resolved, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: resolved,
  }).outputText;

  const mod = { exports: {} };
  moduleCache.set(resolved, mod);

  const req = (spec) => {
    if (spec in mocks) return mocks[spec];
    if (spec.startsWith('node:')) return projectRequire(spec);
    if (spec.startsWith('@/')) {
      return loadTs(path.join(ROOT, 'src', spec.slice(2)));
    }
    if (spec.startsWith('./') || spec.startsWith('../')) {
      return loadTs(path.resolve(path.dirname(resolved), spec));
    }
    return projectRequire(spec);
  };

  const fn = new Function(
    'exports',
    'require',
    'module',
    '__filename',
    '__dirname',
    transpiled
  );
  fn(mod.exports, req, mod, resolved, path.dirname(resolved));
  return mod.exports;
}

const testFiles = [
  'src/utils/utils.test.ts',
  'src/domain/domain.test.ts',
  'src/data/repositories/repositories.test.ts',
  'src/data/repositories/vector-search.test.ts',
];

for (const file of testFiles) {
  loadTs(path.join(ROOT, file));
}

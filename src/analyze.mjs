const byName = (names) => path => names.includes(path);
const matches = (pattern) => path => pattern.test(path);
const lockfiles = ['package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb'];
const MAX_EVIDENCE = 3;

export function analyze(entries) {
  // Git symlinks and submodules are not evidence of regular project files.
  const paths = [...new Set(entries.filter(e => e.type === 'blob' && (!e.mode || ['100644','100755'].includes(e.mode))).map(e => e.path))].sort();
  const has = p => paths.includes(p);
  const some = re => paths.some(p => re.test(p));
  const flutter = has('pubspec.yaml') && (has('lib/main.dart') || has('.metadata') || some(/^lib\/.*\.dart$/));
  const js = has('package.json') && (['metro.config.js','metro.config.cjs','metro.config.mjs','metro.config.ts'].some(has) || has('app.json') && (has('android/build.gradle') || has('android/build.gradle.kts') || some(/^ios\/[^/]+\.xcodeproj\//)));
  if (flutter && js) return {framework:null,score:null,checks:[],reason:'ambiguous'};
  const framework = flutter ? 'Flutter candidate' : js ? 'React Native candidate' : null;
  if (!framework) return {framework:null,score:null,checks:[]};
  const rules = [
    ['README',matches(/^readme(?:\.[^/]+)?$/i),'Document setup, prerequisites, and development commands.'],
    ['Lockfile',byName(flutter ? ['pubspec.lock'] : lockfiles),flutter ? 'For a Flutter application, generate and commit pubspec.lock with flutter pub get. Reusable packages may intentionally omit it.' : 'Use your chosen package manager to generate and commit its lockfile.'],
    ['Test files',matches(flutter ? /^test\/.*_test\.dart$/ : /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec))\.[cm]?[jt]sx?$/),'Add meaningful automated tests and run them in CI.'],
    ['GitHub Actions workflow',matches(/^\.github\/workflows\/[^/]+\.ya?ml$/),'Add a workflow that runs your project checks; other CI providers may be valid alternatives.'],
    ['Static analysis configuration',flutter ? byName(['analysis_options.yaml']) : matches(/^(?:eslint\.config\.[^/]+|\.eslintrc(?:\.[^/]+)?|tsconfig\.json)$/),flutter ? 'Configure Dart analysis and run flutter analyze.' : 'Configure ESLint or TypeScript checks and run them in CI.']
  ];
  const diagnostics = rules.map(([label,predicate,recommendation]) => {
    const found = paths.filter(predicate);
    return {label,ok:found.length>0,evidence:found.slice(0,MAX_EVIDENCE),matchCount:found.length,recommendation};
  });
  return {framework,score:diagnostics.filter(d=>d.ok).length*20,checks:diagnostics.map(d=>[d.label,d.ok]),diagnostics};
}

// Only a conservative subset of repository path characters is emitted into Markdown.
const safePath = path => path.slice(0,180).replace(/[^a-zA-Z0-9_./@+-]/g,'?');
export function report(result) {
  if (!result.framework) return result.reason==='ambiguous'
    ? 'Both Flutter and React Native root-level markers detected. No score generated for an ambiguous repository.'
    : 'No supported root-level mobile project detected. Monorepos and projects without recognizable markers are not evaluated.';
  const lines = result.diagnostics.map(d => {
    const evidence=d.evidence.map(p=>'    - '+String.fromCharCode(96)+safePath(p)+String.fromCharCode(96)).join('\n');
    return '- '+(d.ok?'✅':'⚪')+' **'+d.label+'** — '+(d.ok?'+20':'0')+' pts'
      +(d.ok?'\n'+evidence+(d.matchCount>d.evidence.length?'\n    - '+(d.matchCount-d.evidence.length)+' additional matching file(s)':''):'\n    - Suggestion: '+d.recommendation);
  });
  return 'Detected: '+result.framework+'\n\nRepository hygiene score: **'+result.score+'/100**\n\n'+lines.join('\n')+'\n\nPresence-only heuristic (20 points per signal). Matching files may be unrelated to the mobile project; DevPulse does not read their contents or execute code. Does not establish architecture quality, security, test coverage, or release readiness.';
}

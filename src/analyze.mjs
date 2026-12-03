export function analyze(entries) {
  const paths = new Set(entries.filter(e => e.type === 'blob').map(e => e.path));
  const has = p => paths.has(p);
  const some = re => [...paths].some(p => re.test(p));
  const flutter = has('pubspec.yaml') && (has('lib/main.dart') || has('.metadata') || some(/^lib\/.*\.dart$/));
  const js = has('package.json') && (has('metro.config.js') || has('metro.config.cjs') || has('metro.config.ts') || has('app.json') && (has('android/build.gradle') || has('android/build.gradle.kts') || some(/^ios\/[^/]+\.xcodeproj\//)));
  const framework = flutter ? 'Flutter candidate' : js ? 'React Native candidate' : null;
  if (!framework) return {framework:null,score:null,checks:[]};
  const checks = [
    ['README',some(/^readme(?:\.[^/]+)?$/i)],
    ['Lockfile',flutter ? has('pubspec.lock') : ['package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb'].some(has)],
    ['Test files',flutter ? some(/^test\/.*_test\.dart$/) : some(/(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec))\.[cm]?[jt]sx?$/)],
    ['GitHub Actions workflow',some(/^\.github\/workflows\/[^/]+\.ya?ml$/)],
    ['Static analysis configuration',flutter ? has('analysis_options.yaml') : some(/^(?:eslint\.config\.[^/]+|\.eslintrc(?:\.[^/]+)?|tsconfig\.json)$/)]
  ];
  return {framework,score:checks.filter(([,ok])=>ok).length*20,checks};
}
export function report(result) {
  if (!result.framework) return 'No supported root-level mobile project detected. Monorepos and projects without recognizable markers are not evaluated.';
  return 'Detected: '+result.framework+'\n\nRepository hygiene score: **'+result.score+'/100**\n\n'+result.checks.map(([label,ok])=>'- '+(ok?'✅':'⚪')+' '+label).join('\n')+'\n\nPresence-only heuristic (20 points per signal). Does not establish architecture quality, security, test coverage, or release readiness.';
}

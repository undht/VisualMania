// Compile only checked-in course references. Never accept editor or shared programs.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { OIE_EXERCISES } from '../src/oie/oieExercises';
import { extraInputs } from '../src/oie/caseInputs';

const exercises = OIE_EXERCISES.filter(ex => !ex.isJudgeInteractive);
const dir = mkdtempSync(join(tmpdir(), 'vm-course-'));
const path = 'src/oie/nativeCases.json';
try {
  const file = join(dir, 'references.cpp');
  const exe = join(dir, process.platform === 'win32' ? 'references.exe' : 'references');
  // One translation unit, a private namespace per exercise, fresh streams per case.
  const programs = exercises.map((ex,i) => {
    assert.doesNotMatch(ex.solutionCode, /\b(?:static|scanf|printf|sync_with_stdio)\b/);
    return 'namespace ref' + i + ' {\n' + ex.solutionCode.replace('#include <bits/stdc++.h>', '') + '\n}';
  });
  writeFileSync(file, `#include <bits/stdc++.h>
${programs.join('\n')}
int main(int argc, char** argv) {
  int (*refs[])() = { ${programs.map((_,i) => 'ref'+i+'::main').join(',')} };
  std::istream driver(std::cin.rdbuf());
  std::ostream output(std::cout.rdbuf());
  std::string input;
  while (std::getline(driver,input,'\\0')) {
    std::istringstream in(input);
    std::ostringstream out;
    auto* a = std::cin.rdbuf(in.rdbuf());
    auto* b = std::cout.rdbuf(out.rdbuf());
    std::cout.copyfmt(out);
    if (refs[std::stoi(argv[1])]() || std::cin.bad()) return 1;
    std::cin.rdbuf(a);
    std::cout.rdbuf(b);
    output << out.str() << '\\0';
  }
}`);
  execFileSync('g++', ['-std=c++17','-D_GLIBCXX_ASSERTIONS',file,'-o',exe], {timeout: 90000});
  const rows = exercises.map((ex,i) => {
    const samples = ex.cases.map(c => c.stdin);
    const inputs = samples.concat(extraInputs(ex.id, samples, 0, 64));
    const outputs = execFileSync(exe,[String(i)], {
      input: inputs.join('\0')+'\0', encoding:'utf8', timeout:10000
    }).replaceAll('\r\n','\n').split('\0');
    assert.equal(outputs.pop(),'');
    assert.equal(outputs.length,inputs.length);
    ex.cases.forEach((c,j) => assert.equal(outputs[j].trimEnd(),c.expectedOutput.trimEnd(),ex.id));
    return '  ' + JSON.stringify(ex.id) + ': ' + JSON.stringify(inputs.slice(samples.length)
      .map((input,j) => [input,outputs[samples.length+j]]));
  });
  const json = '{\n' + rows.join(',\n') + '\n}\n';
  if (process.argv.includes('--write')) writeFileSync(path,json);
  else assert.ok(readFileSync(path,'utf8').replaceAll('\r\n','\n') === json, 'Run npm run generate:oie and review changes');
  console.log('Verified native cases for', exercises.length, 'exercises');
} finally {
  rmSync(dir,{recursive:true,force:true});
}

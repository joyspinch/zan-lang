import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {courseEditor,lessonTargets,publicCourses,validateCourse} from '../../zan-site/scripts/courses.mjs';
import {renderLearning} from '../../zan-site/scripts/learning.mjs';

const read=path=>readFileSync(path,'utf8');
const json=path=>JSON.parse(read(path));
const links=lessonTargets();
const sample={id:'external',topic:'start',state:'published',pricing:'paid',title:{zh:'第一课',en:'First lesson'},
  intro:{zh:'示例',en:'<b>{{total}}</b>'},sample:'',packages:['Zan.Gui'],video:'https://school.example.org/course/1',
  cover:'https://images.example.org/cover.png',lessons:[{zh:'开始',en:'Start',link:'https://school.example.org/lesson/1'}]};

test('published material resolves local documentation anchors, examples and related packages in both languages',()=>{
  const root='build/zan-site/';
  const {schema,courses}=json(root+'api/v1/courses.json');
  assert.equal(schema,1);
  const pkgs=json(root+'api/v1/packages.json').packages.map(row=>row.name);
  assert.deepEqual(courses,publicCourses(json('zan-site/snapshots/courses.json'),links,pkgs));
  for(const [prefix,lang] of [['','en'],['zh-cn/','zh']]) {
    const page=read(root+prefix+'learn/index.html');
    assert.doesNotMatch(page,/@@\w+|{{\w+}}|<iframe|<video/);
    for(const course of courses) {
      assert.ok(page.includes(`id="course-${course.id}"`));
      assert.equal(course.state,undefined);
      for(const name of course.packages) assert.ok(read(root+prefix+'packages/index.html').includes(`id="${name}"`));
      for(const lesson of course.lessons) {
        if(lesson.href[lang].startsWith('https:')) continue;
        const [path,id]=lesson.href[lang].split('#');
        assert.ok(read(join(root,prefix,'learn',path)).includes(`id="${id}"`));
      }
    }
  }
});

test('only public courses and available packages appear, and paid media stays on its provider',()=>{
  const draft={...sample,id:'draft',state:'draft',video:''};
  const archived={...sample,id:'archived',state:'archived',sample:'examples/retired',
    lessons:[{...sample.lessons[0],link:'retired#old-chapter'}]};
  const rows=publicCourses([sample,draft,archived],links,[]);
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].packages,[]);
  const page=renderLearning(read('zan-site/views/Learn.Index.html'),rows,json('zan-site/i18n/en/learn.json'),'en');
  assert.doesNotMatch(page,/<iframe|<video|<b>|{{total}}|course-archived|course-draft/);
  assert.match(page,/Subscribe ↗/);
  assert.ok(page.includes(`rel="noopener noreferrer" href="${sample.video}"`));
  assert.ok(page.includes(`href="${sample.lessons[0].link}"`));
  assert.throws(()=>publicCourses([sample,sample],links,[]));
  for(const bad of [{video:''},{video:'http://example.org'},{cover:'https://user@school.example.org/cover'},
    {sample:'templates/../docs'},{sample:'examples/retired'},{lessons:[]},{lessons:[...sample.lessons,...sample.lessons]},
    {lessons:[{...sample.lessons[0],link:'quickstart#unknown'}]},
    {title:{en:'missing translation'}},{private:'not part of the course'}]) {
    assert.throws(()=>validateCourse({...sample,...bad},links));
  }
});

test('course editor protects concurrent edits, stable IDs and package references',async t=>{
  mkdirSync('_scratch',{recursive:true});
  const dir=mkdtempSync(resolve('_scratch','course-review-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'courses.json');writeFileSync(file,'[]');
  const editor=courseEditor(dir);
  const {revision}=await editor.load();
  const create={revision,course:sample,create:true};
  await assert.rejects(editor.save({...create,course:{...sample,packages:['Unknown.Pkg']}}),/未收录/);
  await editor.save(create);
  await assert.rejects(editor.save(create),/刷新/);
  const current=await editor.load();
  await assert.rejects(editor.save({...create,revision:current.revision}),/占用/);
  await editor.save({revision:current.revision,course:{...sample,state:'archived'},create:false});
  assert.deepEqual(publicCourses(json(file),links,[]),[]);
});

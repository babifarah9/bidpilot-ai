import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Navbar } from '../src/components/Navbar';
import { DEMO_OPPORTUNITY } from '../src/data/demoData';

const noop=()=>{};
const render=(activeTab:'dashboard'|'export')=>renderToStaticMarkup(<Navbar activeTab={activeTab} setActiveTab={noop}
  activeOpportunity={DEMO_OPPORTUNITY} opportunities={[DEMO_OPPORTUNITY]} onSelectOpportunity={noop}
  onLoadDemo={noop} onOpenAboutTech={noop} onNewOpportunity={noop}/>);

test('opportunity navigation wraps at desktop widths and exposes phone selector and direct Export',()=>{
  const html=render('dashboard');
  assert.match(html,/aria-label="Opportunity sections"/);
  assert.match(html,/hidden sm:flex flex-wrap/);
  assert.match(html,/sm:hidden px-3 py-2 flex/);
  assert.doesNotMatch(html,/scrollbar-none|overflow-x-auto/);
  for(const id of ['dashboard','documents','spreadsheet','pricing','amendments','compliance','bid','proposal','coverage','readiness','export','history']){
    assert.match(html,new RegExp('<option value="'+id+'"'));
  }
  assert.equal((html.match(/>Export<\/button>/g)||[]).length,1);
  assert.match(html,/New Bid/);
  assert.match(html,/Company Profile/);
});

test('both responsive navigation controls identify the selected Export view',()=>{
  const html=render('export');
  assert.match(html,/<option value="export" selected="">Export<\/option>/);
  assert.equal((html.match(/aria-current="page"/g)||[]).length,2);
});

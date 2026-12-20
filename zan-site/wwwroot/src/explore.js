import { msg } from './messages.js';
import { audiences, setupCommand, projectPrompt } from './onboarding.js';
import { ecosystemGroups, standardLibrary } from './ecosystem.js';
import { searchItems, downloadsUrl } from './content.js';
import { differences, platforms } from './capabilities.js';

const $ = (selector) => document.querySelector(selector);
const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const downloadLink = (label) => `<a class="text-link" href="${downloadsUrl}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;

function keyboardTabs(container, select) {
  const buttons = [...container.querySelectorAll('[role="tab"]')];
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button));
    button.addEventListener('keydown', (event) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
      buttons[nextIndex].focus();
      select(buttons[nextIndex]);
    });
  });
}

function selectTab(button, panel) {
  const changed = button.getAttribute('aria-selected') !== 'true';
  [...button.parentElement.querySelectorAll('[role="tab"]')].forEach((item) => {
    item.setAttribute('aria-selected', String(item === button));
    item.tabIndex = item === button ? 0 : -1;
  });
  panel.setAttribute('aria-labelledby', button.id);
  return changed;
}

function initAudiences() {
  const introductions = {
    developer: msg.buildANativeToolOr,
    beginner: msg.describeAnIdeaAndLet,
    agent: msg.checkAPIsInTheInstalled,
  };
  const panel = $('#audience-panel');
  const render = (button) => {
    const item = audiences[button.dataset.audience];
    const changed = selectTab(button, panel);
    panel.innerHTML = `<div class="audience-lead"><p class="eyebrow">${item.eyebrow}</p><h3>${item.title}</h3><p>${introductions[button.dataset.audience] || item.description}</p><a class="button button-primary" href="${item.href}"${item.href.startsWith('./') ? ' target="_blank"' : ''}>${item.action} ${icon('arrow')}</a></div><div class="audience-points">${item.points.map(([title, description]) => `<details class="detail-disclosure"><summary>${title}</summary><p>${description}</p></details>`).join('')}</div><div class="audience-boundary"><details class="detail-disclosure"><summary>${msg.setupNotes}</summary><p>${item.description}</p><p>${item.boundary}</p></details></div>`;
    if (changed) panel.dispatchEvent(new CustomEvent('zan:panel-change', { bubbles: true }));
  };
  keyboardTabs($('.audience-tabs'), render);
  render($('#audience-developer'));
}

function initDifferences() {
  const previews = {
    'MARKUP → 138 NATIVE CONTROLS': [msg.htmlAndCSSOnThe, msg.label138NativeControlsAndD3D12],
    'COMPILER-LEVEL BINDING & ADT': [msg.bindingTAndGenericADTs, msg.staticallyCheckedTwoWayBindings],
    'ARC WITHOUT LIFETIME TAX': [msg.arcWithoutLifetimeAnnotations, msg.mirOptimizesReferenceCountsDebug],
    'EXACT NAMESPACE PRUNING': [msg.exactImportsFromSource, msg.usingXDoesNotPull],
    'SELF-HOSTED FULL-STACK TOOLCHAIN': [msg.oneSelfHostedToolchain, msg.compilerRuntimeLSPAndDAP],
    'EVIDENCE-FIRST AI WORKFLOW': [msg.sourceAndDiagnosticsForAI, msg.useZanMcpAndApi],
  };
  $('#difference-cards').innerHTML = differences.map((item, index) => {
    const [title, description] = previews[item.label] || [item.title, item.description];
    return `<article class="difference-card"><p class="eyebrow">0${index + 1} / ${item.label}</p><h3>${escape(title)}</h3><p>${escape(description)}</p><details class="detail-disclosure"><summary>${msg.implementationDetails}</summary><p>${escape(item.description)}</p><div class="difference-detail">${escape(item.detail)}</div>${downloadLink(msg.getTheSDKAndPackages)}</details></article>`;
  }).join('');
}

function initSetup() {
  $('#ai-setup').innerHTML = `<article class="setup-card"><span class="setup-number">01</span><h3>${msg.downloadAndExtractTheSDK}</h3><p>${msg.followTheReleaseInstructionsFor}</p>${downloadLink(msg.downloadLink)}<small>${msg.useThePrebuiltToolsYou}</small><details class="detail-disclosure"><summary>${msg.checkTheSDKLayout}</summary><p>${msg.examplePathPrefix} <code>D:\\Zan</code> ${msg.checkFor} <code>tools/zan-mcp.exe</code> ${msg.and} <code>toolchain/zanc.exe</code>${msg.sentenceEnd}</p><p>${msg.keepTheDLLsToolchainAnd}</p></details></article><article class="setup-card"><span class="setup-number">02</span><h3>${msg.initializeTheWorkspace}</h3><p>${msg.replaceThePathsAndRun}</p><div class="setup-command"><pre id="init-command">${escape(setupCommand)}</pre><button class="copy-action" data-copy-target="init-command">${msg.copyPowerShellCommands}</button></div><details class="detail-disclosure"><summary>${msg.whatGetsInstalled}</summary><p>${msg.thisAddsRulesSkillsAnd}</p></details></article><article class="setup-card"><span class="setup-number">03</span><h3>${msg.connectAndVerify}</h3><p>${msg.openTheProjectInYour} <code>zan_start_here</code>${msg.sentenceEnd}</p><button class="text-link" data-guide="ai">${msg.editorConfiguration}</button><details class="detail-disclosure"><summary>${msg.troubleshootTheConnection}</summary><p>${msg.open} <code>D:\\work\\hello-zan</code> ${msg.replaceWithYourPathEnable}</p><p>${msg.missingToolsCheckSDKPaths}</p></details></article>`;
  const idea = $('#project-idea');
  const custom = $('#project-custom');
  const updatePrompt = () => { $('#project-prompt').textContent = projectPrompt(idea.value, custom.value); };
  idea.addEventListener('change', () => {
    custom.value = '';
    updatePrompt();
  });
  custom.addEventListener('input', updatePrompt);
  updatePrompt();
  const oldPromptButton = $('#copy-ai-prompt');
  const replacement = oldPromptButton.cloneNode(true);
  oldPromptButton.replaceWith(replacement);
  replacement.dataset.copyTarget = 'project-prompt';
  const copyFeedback = new WeakMap();
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-target]');
    if (!button) return;
    const target = document.getElementById(button.dataset.copyTarget);
    if (!target) return;
    const feedback = copyFeedback.get(button) || { nodes: [...button.childNodes].map(node => node.cloneNode(true)), timer: 0 };
    window.clearTimeout(feedback.timer);
    copyFeedback.set(button, feedback);
    try {
      await navigator.clipboard.writeText(target.textContent);
      button.textContent = msg.copied;
    } catch {
      for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      }
      const range = document.createRange();
      range.selectNodeContents(target);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      button.textContent = msg.selectedPressCtrlCmdC;
    }
    window.clearTimeout(feedback.timer);
    feedback.timer = window.setTimeout(() => {
      button.replaceChildren(...feedback.nodes);
      copyFeedback.delete(button);
    }, 2500);
  });
}

function initPlatforms() {
  const highlights = {
    windows: msg.d3d12GraphicsBuildAnExe,
    linux: msg.staticMuslELFWithoutExternal,
    macos: msg.machOCrossLinkingWith,
    android: msg.buildWithEmitApkAnd,
    ios: msg.uikitCoreTextAndEmitIpa,
    openharmony: msg.buildWithEmitHapAnd,
    wasi: msg.compileToWasmForBrowsers,
  };
  const tabs = $('#platform-tabs');
  const panel = $('#platform-panel');
  tabs.innerHTML = platforms.map((item, index) => `<button role="tab" id="platform-${item.id}" aria-controls="platform-panel" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-platform="${item.id}">${item.title}</button>`).join('');
  function render(button) {
    const item = platforms.find((platform) => platform.id === button.dataset.platform);
    const changed = selectTab(button, panel);
    panel.innerHTML = `<div class="platform-lead"><span class="platform-badge">${item.status}</span><h3>${item.title}</h3><p>${item.description}</p><code>${item.arch}</code><p class="boundary">${highlights[item.id] || item.ship}</p></div><details class="detail-disclosure"><summary>${msg.view} ${item.title} ${msg.buildGraphicsAndDeliveryDetails}</summary><dl class="platform-facts"><div><dt>${msg.compile}</dt><dd>${item.compile}</dd></div><div><dt>${msg.run}</dt><dd>${item.run}</dd></div><div><dt>${msg.gui}</dt><dd>${item.gui}</dd></div><div><dt>${msg.ship}</dt><dd>${item.ship}</dd></div><div><dt>${msg.notes}</dt><dd class="boundary">${item.limit}</dd></div></dl></details>`;
    if (changed) panel.dispatchEvent(new CustomEvent('zan:panel-change', { bubbles: true }));
  }
  keyboardTabs(tabs, render);
  render($('#platform-' + platforms[0].id));
}

function initEcosystem() {
  const uses = {
    desktop: msg.guiGroupSummary,
    server: msg.protocolsWebServicesDAGWorkflows,
    data: msg.databasesORMZanDbBM25And,
    game: msg.fixedStepSimulationsAndSeven,
    system: msg.desktopToolsCryptographyFileMonitoring,
    integration: msg.llmRetrievalAgentsEightCommercial,
  };
  $('#ecosystem-map').innerHTML = ecosystemGroups.map((item) => `<article class="ecosystem-domain">${icon(item.icon)}<h3>${item.title}</h3><p>${uses[item.id] || item.description}</p><span class="domain-package-count">${item.packages.length} ${msg.packageUnit}</span><button type="button" class="text-link domain-explore" data-explore-category="${item.id}" aria-controls="packages-grid" aria-label="${msg.browseCategory} ${escape(item.title)}${msg.categorySeparator} ${item.packages.length} ${msg.packageCountSuffix}">${msg.browseCategory} ${item.packages.length} ${msg.packageCountSuffix} ${icon('arrow')}</button><details class="detail-disclosure"><summary>${msg.view} ${item.title} ${msg.packagesAndIdeas}</summary><p>${item.description}</p><div class="domain-example"><strong>${msg.projectIdea}</strong>${escape(item.example)}</div><div class="domain-packages">${item.packages.map((name) => `<span>${name}</span>`).join('')}</div></details></article>`).join('');
  $('#stdlib-foundation').innerHTML = `<h3>${msg.systemTheSharedFoundation}</h3><p>${msg.theSDKIncludesTheCore}</p><details class="detail-disclosure"><summary>${msg.view} ${standardLibrary.length} ${msg.coreLibraryAreas}</summary><p>${msg.packageNamesDifferFromNamespaces}</p><div class="stdlib-list">${standardLibrary.map((item) => `<div><h4>${item.title}</h4><p>${item.description}</p></div>`).join('')}</div></details>`;
}

function enhanceGuides() {
  searchItems.push(...[
    [msg.whyChooseZan, msg.pathsForDevelopersBeginnersAnd, 'why-zan', 'spark'],
    [msg.searchStartWithAI, msg.getAPromptForSDK, 'ai-start', 'spark'],
    [msg.downloadSDKAndPackages, msg.officialReleasesNotesAndAvailable, 'start', 'box'],
    [msg.targetPlatforms, 'Windows Linux macOS Android iOS OpenHarmony WASI', 'platforms', 'chip'],
    [msg.designChoices, msg.selectiveCompilationSourceUIAnd, 'difference', 'code'],
  ].map(([title, description, section, iconName]) => ({ title, description, section, kind: 'SECTION', icon: iconName })));
}

[initAudiences, initDifferences, initSetup, initPlatforms, initEcosystem, enhanceGuides].forEach((init) => {
  try { init(); } catch (error) { console.error('Zan site section failed:', init.name, error); }
});

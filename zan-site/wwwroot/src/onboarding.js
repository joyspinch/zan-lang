import { msg } from './messages.js';
import { distributionRepo } from './content.js';

export const audiences = {
  developer: {
    eyebrow: msg.bringYourExperience,
    title: msg.familiarExpressionsNativeControl,
    description: msg.tryASmallDesktopTool,
    points: [
      [msg.startWithFamiliarSyntax, msg.cStyleSyntaxHelpsFocus],
      [msg.connectThePieces, msg.sourceLibrariesGUINativeInterop],
      [msg.workAlongsideAI, msg.giveYourAssistantSignaturesSource],
    ],
    action: msg.exploreTheDesign, href: '#difference',
    boundary: msg.zanDoesNotRunNET,
  },
  beginner: {
    eyebrow: msg.startWithOneClearGoal,
    title: msg.buildSomethingSmallFirst,
    description: msg.startWithAToDo,
    points: [
      [msg.describeYourIdea, msg.tryBuildAToDo],
      [msg.getHelpWithSetup, msg.pasteThePromptIntoZCode],
      [msg.makeItWorkFirst, msg.askHowToLaunchThe],
    ],
    action: msg.buildMyFirstProject, href: '#ai-start',
    boundary: msg.toBuildLocallyUseA,
  },
  agent: {
    eyebrow: msg.useAPIsAsContext,
    title: msg.checkTheSourceBeforeGenerating,
    description: msg.readProjectConventionsLookUp,
    points: [
      [msg.discoverProjectsAndAPIs, msg.useZanStartHereZan],
      [msg.verifyWithStructuredResults, msg.zanCompileAndZanBuild],
      [msg.portableProjectRules, msg.initAgentInstallsRulesSkills],
    ],
    action: msg.readTheAgentGuide, href: './agent-guide.md',
    boundary: msg.toolsDependOnYourSDK,
  },
};

export const setupCommand = String.raw`New-Item -ItemType Directory -Force "D:\work\hello-zan" | Out-Null
& "D:\Zan\tools\zan-mcp.exe" --init-agent "D:\work\hello-zan"`;

export const editorConfigs = {
  claude: { title: 'Claude Code', file: '.mcp.json', config: { mcpServers: { zan: { type: 'stdio', command: 'D:/Zan/tools/zan-mcp.exe', args: ['--stdio', '.'], env: {} } } } },
  cursor: { title: 'Cursor', file: '.cursor/mcp.json', config: { mcpServers: { zan: { command: 'D:/Zan/tools/zan-mcp.exe', args: ['--stdio', '.'] } } } },
  vscode: { title: 'VS Code / Copilot', file: '.vscode/mcp.json', config: { servers: { zan: { type: 'stdio', command: 'D:/Zan/tools/zan-mcp.exe', args: ['--stdio', '${workspaceFolder}'] } } } },
};

const projects = {
  todo: msg.aDesktopToDoList,
  csv: msg.aToolToReadSpreadsheets,
  api: msg.aSmallServiceWithA,
};

export function projectPrompt(key = 'todo', custom = '') {
  const idea = custom.trim().replace(/\s+/g, ' ') || projects[key] || projects.todo;
  const siteContext = typeof window === 'undefined' ? '' : `${msg.firstReadTheZanDocumentation} ${new URL('llms.txt', window.location.href).href} ${msg.andConsultTheFullReference} ${new URL('llms-full.txt', window.location.href).href}${msg.ifTheSiteIsUnavailable}`;
  return `${msg.iAmNewToProgramming} ${idea}${msg.sentenceEnd}${siteContext} ${msg.readTheOfficialInstallationGuide} ${distributionRepo}${msg.installPrompt}`;
}

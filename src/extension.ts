import * as vscode from 'vscode';
import { SearchController } from './controller';
import { activeSearchableFileUri } from './scope';
import { SearchViewProvider } from './view/provider';

export interface WeSearchApi {
  controller: SearchController;
  provider: SearchViewProvider;
}

export async function activate(context: vscode.ExtensionContext): Promise<WeSearchApi> {
  const holder: { provider?: SearchViewProvider } = {};

  const controller = new SearchController(context, {
    post: (message) => holder.provider?.post(message),
    showPanel: (focusInput) => {
      holder.provider?.show();
      if (focusInput) holder.provider?.focusInput();
    },
  });

  const provider = new SearchViewProvider(context, controller);
  holder.provider = provider;

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SearchViewProvider.viewId, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  await controller.initialize();

  context.subscriptions.push(
    vscode.commands.registerCommand('wesearch.open', () => {
      provider.show();
      provider.focusInput();
    }),

    vscode.commands.registerCommand('wesearch.searchInFolder', async (uri?: vscode.Uri) => {
      if (uri) await controller.commandSearchInFolder(uri);
    }),

    vscode.commands.registerCommand('wesearch.searchInFile', async (uri?: vscode.Uri) => {
      const target = uri ?? activeSearchableFileUri();
      if (target) await controller.commandSearchInFile(target);
    }),

    vscode.commands.registerCommand(
      'wesearch.searchInFiles',
      async (uri?: vscode.Uri, selected?: vscode.Uri[]) => {
        await controller.commandSearchInFiles(uri, selected);
      }
    ),

    vscode.commands.registerCommand('wesearch.searchSelection', () => controller.commandSearchSelection()),

    vscode.commands.registerCommand('wesearch.rerun', async () => {
      provider.show();
      await controller.rerun();
    }),

    vscode.commands.registerCommand('wesearch.cancel', () => controller.cancel()),

    vscode.commands.registerCommand('wesearch.clearResults', () => {
      provider.show();
      controller.clearResults();
    }),

    vscode.commands.registerCommand('wesearch.collapseAll', () => {
      provider.post({ type: 'toggleCollapseAll' });
    })
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => controller.noteActiveEditorChanged()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('wesearch')) controller.onConfigurationChanged();
    })
  );

  context.subscriptions.push({ dispose: () => controller.dispose() });

  return { controller, provider };
}

export function deactivate(): void {
  // 无需清理：所有 disposables 已注册到 context.subscriptions
}

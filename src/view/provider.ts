/** Webview 视图提供者：负责 HTML、消息队列与面板生命周期 */

import * as vscode from 'vscode';
import type { SearchController } from '../controller';
import type { ExtensionMessage, WebviewMessage } from '../types';
import { getWebviewHtml } from './html';

export class SearchViewProvider implements vscode.WebviewViewProvider {
  static readonly viewId = 'wesearch.results';

  private view?: vscode.WebviewView;
  private ready = false;
  private queue: ExtensionMessage[] = [];
  private pendingFocus = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly controller: SearchController
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.ready = false;
    this.queue = [];
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    view.webview.html = getWebviewHtml(view.webview, this.context.extensionUri);
    view.webview.onDidReceiveMessage((message: WebviewMessage) => {
      if (message?.type === 'ready') {
        this.ready = true;
        void (async () => {
          // init 必须先于队列里的增量消息（append / done）到达前端
          await this.controller.handleMessage(message);
          this.flushQueue();
          if (this.pendingFocus) {
            this.pendingFocus = false;
            this.post({ type: 'focusInput' });
          }
        })();
        return;
      }
      void this.controller.handleMessage(message);
    });
    view.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
      this.queue = [];
      this.controller.resetForDisposedView();
    });
  }

  post(message: ExtensionMessage): void {
    if (!this.ready || !this.view) {
      this.queue.push(message);
      if (this.queue.length > 500) this.queue.shift();
      return;
    }
    void this.view.webview.postMessage(message);
  }

  show(): void {
    if (this.view) {
      this.view.show(false);
      return;
    }
    void vscode.commands.executeCommand(`${SearchViewProvider.viewId}.focus`);
  }

  focusInput(): void {
    if (!this.ready || !this.view) {
      this.pendingFocus = true;
      this.show();
      return;
    }
    this.post({ type: 'focusInput' });
  }

  private flushQueue(): void {
    const pending = this.queue;
    this.queue = [];
    for (const message of pending) {
      void this.view?.webview.postMessage(message);
    }
  }
}

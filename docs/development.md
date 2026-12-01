# 開發與驗證

以下命令從 `game/` 執行。首次安裝或拉取依賴更新後，以 `npm ci` 按 `package-lock.json` 安裝相同版本，然後執行 `npm run dev`。遊戲入口為開發伺服器的 `/game.html`；`?fresh=1` 會重設目前瀏覽器的遊戲存檔，日常試玩請使用一般入口。

## 選擇檢查

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 完整 TypeScript 型別檢查，再建置正式版本 |
| `npm run test:input` | 按鍵綁定、衝突處理及搖桿數學 |
| `npm run test:perf` | 畫質設定儲存、動態解析度、陰影及繪圖最佳化 |
| `npm run test:runners` | 瀏覽器測試的成功／失敗判定 |
| `node --test tools/browser-options.test.mjs` | 瀏覽器平台預設值與覆寫優先順序 |
| `node --test tools/tstest.test.mjs tools/shot.test.mjs` | 測試執行器的參數、失敗狀態及截圖命令的參數檢查 |
| `npm run check -- --fast` | 型別、lint、依賴、重複程式、格式及檔案大小檢查 |
| `npm run check` | 上述檢查，加上自動測試、正式建置與瀏覽器測試組 |

局部測試通過只代表該範圍通過。報告應列出實際執行的檢查；遇到既有失敗時，與修改前同一個 main 版本比對，保留失敗訊息。不要為通過檢查而放寬基準檔。

Windows 若連未修改的檔案也出現大量格式失敗，先比對 checkout 的 CRLF 與儲存庫原始 LF 換行。確認差異前，不要順便重排無關程式。

## 瀏覽器與截圖

`tools/shot.mjs` 與 `tools/test-helpers.mjs` 的 `openPeaceRaid`、`launchGame`（含 `startSuite`）在 Windows、macOS 預設啟動已安裝的 Chrome，Linux 使用 `/usr/bin/chromium`。其他未採用共用選擇器的工具仍依各自設定啟動。

可設定 `SHOT_BROWSER_CHANNEL=msedge` 改用已安裝的 Edge，或以 `SHOT_BROWSER_PATH` 指定執行檔；兩者都有設定時，以執行檔優先。這些是環境變數，例如 PowerShell 可先執行 `$env:SHOT_BROWSER_CHANNEL = 'msedge'`。

```sh
node tools/shot.mjs http://localhost:5173/game.html playlogs/captures/game.png 2500
```

`node tools/shot.mjs --help` 可查看參數；等待時間必須為有限的非負毫秒數。截圖或執行自訂檢查失敗時，工具仍會關閉它啟動的瀏覽器。

截圖與效能證據應放在本機忽略的資料夾。測試請使用獨立瀏覽器資料，不要重設試玩者的存檔或占用他們的伺服器。

## 介面修改驗收

- 文字欄位、下拉選單及輸入法組字不應觸發遊戲動作；放開先前按住的移動鍵仍應停止移動。
- 設定的開關應能以可辨識的名稱找到，並同步回報按下狀態。
- 角色分享碼只有在剪貼簿寫入成功後才顯示已複製。剪貼簿不可用時可選取文字手動複製；讀取尚未結束就離開分頁時，不應套用舊請求。

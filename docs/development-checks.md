# 開發檢查

先在 `game/` 執行 `npm install` 安裝專案依賴。以下命令由儲存庫根目錄執行，不依賴 Unix 的 `/tmp` 或全域 TypeScript。

```sh
node game/tools/check-types.mjs
node game/tools/check-types.mjs --game-only
```

第一個命令檢查 `game/tsconfig.json` 包含的所有程式，並保留編譯器的失敗狀態。第二個只檢查 `game/src/game/` 及其引用，適合定位遊戲模組的錯誤；它不涵蓋外層 `game/src/main.ts`，也不能代替完整檢查或 `cd game && npm run build`。命令可從其他工作目錄以正確的腳本路徑執行。

2026-11-29 的基準版本 `52f1437` 中，完整型別檢查有 63 筆既有錯誤，來自 `game/src/main.ts` 的相對匯入及後續型別錯誤。診斷局部修改時應保留完整檢查結果，與修改前版本比較；局部檢查通過不代表此問題已修復。

## 截圖

啟動開發伺服器後，可擷取實際遊戲入口：

```sh
node game/tools/shot.mjs http://localhost:5173/game.html screenshot.png 2500
```

Windows 與 macOS 預設使用已安裝的 Chrome；Linux 沿用 `/usr/bin/chromium`。可設定環境變數 `SHOT_BROWSER_CHANNEL=msedge` 改用已安裝的 Edge，或設定 `SHOT_BROWSER_PATH` 指定瀏覽器執行檔，後者優先。使用方式請見 `node game/tools/shot.mjs --help`。輸出的 renderer 資訊可協助辨識硬體或軟體繪圖，截圖本身不代表效能測量。

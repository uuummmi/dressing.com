# 👗 AI 智慧穿搭顧問（網頁版）

上傳全身照，透過 Groq 視覺語言模型分析身形比例，產出整套穿搭建議與避雷指南。
邏輯搬自 Colab 筆記本「AI穿搭顧問_Groq文字版」：同樣的系統提示、JSON 格式、自動挑選模型與自動重試。

## 檔案

| 檔案 | 內容 |
|---|---|
| `index.html` | 網頁本體 |
| `style.css` | 版面樣式 |
| `app.js` | 照片前處理、呼叫 Groq、顯示與下載報告 |
| `prompt.js` | 系統提示與 JSON Schema（與筆記本一致） |
| `sample.js` | 「看範例報告」用的示意資料 |

## 用 GitHub Pages 架站

1. 到 https://github.com/new 建立新的 repository，名稱例如 `ai-stylist`，選 **Public**，按 Create。
2. 在新 repo 頁面點 **uploading an existing file**，把上面 5 個檔案（加上這份 README）拖進去，按 **Commit changes**。
3. 進入 repo 的 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save。
4. 等 1~2 分鐘，網址會出現在同一頁：`https://你的帳號.github.io/ai-stylist/`

## API Key 安全

網站是純前端，**不要把 Groq API Key 寫進任何檔案上傳到 GitHub**。
使用者在網頁上方貼上自己的 Key，Key 只存在該裝置的瀏覽器（localStorage），直接送到 Groq。
展示時可以在自己的電腦先貼好 Key，取消勾選「記住在這台裝置」則關掉分頁就清除。

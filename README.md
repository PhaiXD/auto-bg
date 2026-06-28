# 🎨 auto-bg — AI Background Studio

Remove backgrounds and generate stunning AI backgrounds using the **Photoroom API**.

Built with **FastAPI** (backend) + **Tailwind CSS** / **Vanilla JS** (frontend SPA).

![Python](https://img.shields.io/badge/Python-3.9+-blue?logo=python)
![FastAPI](https://img.shields.io/badge/FastAPI-0.110+-009688?logo=fastapi)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-v3-38bdf8?logo=tailwindcss)

---

## ✨ Features

| Feature | Description |
|---|---|
| ✂️ **Dicut BG** | Drag-and-drop multiple images to remove backgrounds in parallel |
| 🖼️ **Add BG** | Generate AI-powered backgrounds with text prompts |
| 🪄 **Cross-tab flow** | Send processed images from Dicut → Add BG seamlessly |
| 🔄 **Regenerate** | Reject & regenerate backgrounds with one click |
| 🔑 **localStorage Auth** | API key stored in browser — never touches the server |
| 🎨 **Settings Modal** | Glassmorphism modal with blurred backdrop |

---

## 🚀 Quick Start

```bash
# 1. Clone the repo
git clone https://github.com/your-user/auto-bg.git
cd auto-bg

# 2. Create a virtual environment (recommended)
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # macOS / Linux

# 3. Install dependencies
pip install -r requirements.txt

# 4. Run the app
uvicorn main:app --reload
```

The app will open at **http://localhost:8000**.

---

## 🔑 API Key

1. Sign up at [photoroom.com/api](https://www.photoroom.com/api)
2. Copy your API key
3. Click **⚙️ Settings** in the app and paste your key
4. The key is saved in your browser's `localStorage` (never sent to our server)

---

## 📁 Project Structure

```
auto-bg/
├── main.py                 # FastAPI backend (API proxy + static server)
├── static/
│   ├── index.html          # SPA frontend (Tailwind CSS)
│   └── app.js              # Frontend logic (vanilla JS)
├── requirements.txt        # Python dependencies
└── README.md
```

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/dicut` | Remove background from an image |
| `POST` | `/api/add-bg` | Generate AI background with a prompt |

Both endpoints expect the Photoroom API key in the `X-Api-Key` header.

---

## 📄 License

MIT

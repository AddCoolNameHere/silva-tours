# 🧭 Silva Tours

**As aventuras de Simone & Angelo** — um mapa-múndi interativo com as viagens da família,
com fotos e vídeos geolocalizados em cada cidade visitada.

## Como funciona

- O site é um mapa em tela cheia (estilo mapa antigo) com um pin em cada país visitado.
- Clicando no país, o mapa dá zoom e mostra as cidades; clicando na cidade, abre a galeria
  de fotos e vídeos daquele lugar.
- Os dados do mapa (`data/trips.json`) são **gerados automaticamente** a partir das fotos.

## Adicionando fotos e vídeos

1. Coloque os arquivos na pasta do país correspondente:

   ```
   photos/
   ├── noruega/
   ├── portugal/
   ├── espanha/
   ├── eua/
   └── holanda/
   ```

   Formatos: `jpg`, `jpeg`, `png`, `webp`, `avif` (fotos) · `mp4`, `webm`, `mov`, `m4v` (vídeos).
   ⚠ Evite HEIC (fotos de iPhone sem conversão) — a maioria dos navegadores não abre.

2. Faça commit e push. O GitHub Actions:
   - lê o **GPS embutido (EXIF)** de cada foto;
   - descobre a **cidade** automaticamente (Nominatim/OpenStreetMap, com cache em `data/geocache.json`);
   - gera `data/trips.json` e publica o site no GitHub Pages.

3. Fotos **sem GPS** (e vídeos) caem em `data/pending.json`. Abra **`admin.html`** no site
   publicado (ou localmente), atribua a cidade de cada uma (buscando por nome ou clicando no
   mapa), baixe o `manual-locations.json` gerado, coloque-o em `data/` e faça push.

## Adicionando um país novo

Edite `data/countries.json` e adicione o país (id = nome da pasta, nome, bandeira, centro,
zoom, bounds). Depois crie a pasta `photos/<id>/` e adicione as fotos.

## Rodando localmente

```bash
npm install          # uma vez
npm run build        # gera data/trips.json a partir das fotos
npm run serve        # abre em http://localhost:8000
```

## Estrutura

```
index.html            página principal (mapa)
admin.html            painel para atribuir localização a fotos sem GPS
css/style.css         estilo "mapa antigo"
js/app.js             lógica do mapa, galeria e lightbox
js/admin.js           lógica do painel admin
data/countries.json   países visitados (fonte editável)
data/trips.json       dados do mapa (GERADO — não editar à mão)
data/pending.json     mídias sem localização (GERADO)
data/manual-locations.json  atribuições manuais (vem do admin)
data/geocache.json    cache de geocodificação (GERADO)
scripts/build-data.mjs  gerador de dados
photos/<pais>/        suas fotos e vídeos
```

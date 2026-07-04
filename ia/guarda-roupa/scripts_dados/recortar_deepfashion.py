import os
import json
from PIL import Image

DIR_IMAGENS_ORIGINAIS = '../datasets/DeepFashion2/original_images/train/image'
DIR_JSONS_ORIGINAIS = '../datasets/DeepFashion2/original_images/train/annos'
DIR_RECORTES = './recortes'

def criar_pastas():
    if not os.path.exists(DIR_RECORTES):
        os.makedirs(DIR_RECORTES)

def processar_dataset():
    criar_pastas()

    imagens = [f for f in os.listdir(DIR_IMAGENS_ORIGINAIS) if f.endswith('.jpg')]
    total_imagens = len(imagens)
    
    print(f"Iniciando o processamento de {total_imagens} imagens...")
    
    contador_sucesso = 0
    
    for nome_imagem in imagens:
        caminho_imagem = os.path.join(DIR_IMAGENS_ORIGINAIS, nome_imagem)

        nome_json = nome_imagem.replace('.jpg', '.json')
        caminho_json = os.path.join(DIR_JSONS_ORIGINAIS, nome_json)

        if not os.path.exists(caminho_json):
            continue
            
        try:
            img = Image.open(caminho_imagem).convert("RGB")
            
            with open(caminho_json, 'r', encoding='utf-8') as f:
                dados_json = json.load(f)

            for chave, dados_item in dados_json.items():
                if chave.startswith('item'):
                    categoria = dados_item.get('category_name', 'outros').replace(' ', '_')
                    box = dados_item.get('bounding_box')
                    
                    if box and len(box) == 4:
                        x1, y1, x2, y2 = box

                        recorte = img.crop((x1, y1, x2, y2))

                        pasta_categoria = os.path.join(DIR_RECORTES, categoria)
                        if not os.path.exists(pasta_categoria):
                            os.makedirs(pasta_categoria)

                        nome_salvamento = f"{nome_imagem.replace('.jpg', '')}_{chave}.jpg"
                        caminho_salvamento = os.path.join(pasta_categoria, nome_salvamento)
                        
                        recorte.save(caminho_salvamento, "JPEG", quality=95)
                        contador_sucesso += 1
                        
        except Exception as e:
            print(f"Erro ao processar a imagem {nome_imagem}: {e}")
            
        if (imagens.index(nome_imagem) + 1) % 500 == 0:
            print(f"Progresso: {imagens.index(nome_imagem) + 1}/{total_imagens} imagens processadas...")

    print("-" * 50)
    print(f"Total de peças de roupa recortadas e salvas: {contador_sucesso}")

if __name__ == "__main__":
    processar_dataset()
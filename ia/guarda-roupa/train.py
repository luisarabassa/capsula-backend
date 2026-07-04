import torch

def train(model, loader, optimizer, criterion, device):
    #avisa a rede neural q esse é modo de treinamento e ativa o dropout e a batch normalization
    model.train()

    total_correct = 0
    total_loss = 0

    #o loader q entrega as imagens em lotes de 16 imagens(config.py)
    for images, labels in loader:

        #move as respostas certas pra memoria do dispositivo (GPU ou CPU)
        images = images.to(device)
        labels = labels.to(device)

        #limpa os erros da rodada anterior, pra evitar que os erros se acumulem
        optimizer.zero_grad()

        #faz a previsão da rede neural
        outputs = model(images)

        #calcula o erro entre a previsão da rede neural e as respostas certas, usando a função de perda (criterion), quanto mais errada maior é o loss
        loss = criterion(outputs, labels)

        #identifica qual filtro causou o erro, pra saber como ajustar os filtros pra reduzir esse erro
        loss.backward()
        
        #ajusta os filtros da rede neural pra reduzir o erro na próxima rodada
        optimizer.step()

        #acumula o erro total pra calcular a média do erro no final da época
        total_loss += loss.item()

        #pega a classe que teve maior probabilidade (palpite final) pra cada imagem do lote
        predictions = outputs.argmax(dim=1)

        #conta quantas imagens ela acertou neste lote
        total_correct += (
            predictions == labels
        ).sum().item()

    #calcula a média de acertos e erros no final da época
    accuracy = total_correct / len(loader.dataset)
    avg_loss = total_loss / len(loader)

    return avg_loss, accuracy
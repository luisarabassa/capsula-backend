import torch
import os
import random
import numpy as np
from datetime import datetime

from torch import nn
from torch import optim

from config import CONFIG
from data import load_data
from model import CNN
from train import train

def set_seed(seed):
    torch.manual_seed(seed)
    np.random.seed(seed)
    random.seed(seed)

def evaluate_model(model, test_loader, criterion, device):
    model.eval()
    total_correct = 0
    total_loss = 0.0

    with torch.no_grad():
        for images, labels in test_loader:
            images = images.to(device)
            labels = labels.to(device)
            outputs = model(images)
            loss = criterion(outputs, labels)
            total_loss += loss.item()
            predictions = outputs.argmax(dim=1)
            total_correct += (predictions == labels).sum().item()

    accuracy = total_correct / len(test_loader.dataset)
    avg_loss = total_loss / len(test_loader)
    return avg_loss, accuracy

set_seed(99)

def main():
    device = CONFIG["device"]
    print(f"Dispositivo utilizado: {device}")

    train_loader, test_loader = load_data(
        CONFIG["dataset_path"],
        CONFIG["batch_size"]
    )

    model = CNN().to(device)
    criterion = nn.CrossEntropyLoss()

    optimizer = optim.Adam([
        {"params": model.network.features[7].parameters(), "lr": 0.00003},
        {"params": model.network.classifier.parameters(),  "lr": 0.0003},
    ])

    scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
        optimizer, mode='min', factor=0.5, patience=3
    )

    print("\nTreinando a CNN com EfficientNetV2...")
    print("=" * 75)

    for epoch in range(CONFIG["epochs"]):
        loss, accuracy = train(model, train_loader, optimizer, criterion, device)
        scheduler.step(loss)
        current_lr = optimizer.param_groups[0]['lr']
        print(f"Época [{epoch+1}/{CONFIG['epochs']}] -> Loss: {loss:.4f} | Acurácia no treino: {accuracy*100:.2f}% | lr: {current_lr:.6f}")

    print("=" * 75)
    print("Treinamento concluído")

    print("\nTestando o modelo no conjunto de teste...")
    test_loss, test_acc = evaluate_model(model, test_loader, criterion, device)
    print(f"Desempenho Final:\nLoss no teste: {test_loss:.4f} | Acurácia no teste: {test_acc*100:.2f}%")

    os.makedirs("models_saved", exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"models_saved/model_efficientnet_{timestamp}.pth"
    
    checkpoint = {
        "model_state_dict": model.state_dict(),
        "classes": train_loader.dataset.classes,
        "config": CONFIG
    }
    torch.save(checkpoint, filename)
    print(f"\nModelo salvo em: {filename}")

if __name__ == "__main__":
    main()
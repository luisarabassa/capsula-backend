import os
import shutil
from torchvision import datasets, transforms
from torch.utils.data import DataLoader


def remove_hidden_folders(path):
    for root, dirs, files in os.walk(path):
        for dir_name in dirs:
            if dir_name.startswith("."):
                shutil.rmtree(os.path.join(root, dir_name), ignore_errors=True)


def load_data(dataset_path, batch_size):
    remove_hidden_folders(dataset_path)

    train_transform = transforms.Compose([
        transforms.Resize((128, 128)),                                          
        transforms.RandomHorizontalFlip(),                                     
        transforms.RandomRotation(10),                                         
        transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.2),
        transforms.ToTensor(),                                                
        transforms.Normalize([0.485, 0.456, 0.406],
                             [0.229, 0.224, 0.225])
    ])

    test_transform = transforms.Compose([
        transforms.Resize((128, 128)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406],
                             [0.229, 0.224, 0.225])
    ])

    train_dataset = datasets.ImageFolder(root=f"{dataset_path}/train", transform=train_transform)
    test_dataset  = datasets.ImageFolder(root=f"{dataset_path}/test",  transform=test_transform)

    train_loader = DataLoader(train_dataset, batch_size=batch_size, shuffle=True)
    test_loader  = DataLoader(test_dataset,  batch_size=batch_size)

    print(f"classes carregadas: {train_dataset.classes}")
    return train_loader, test_loader
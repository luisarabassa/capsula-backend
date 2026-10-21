import torch

CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 8,
    "learning_rate": 0.0003,
    "epochs": 40,
    "optimizer": "adam",
    "device": "cuda" if torch.cuda.is_available() else "cpu"
}


"""
95% cravado
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 16,
    "learning_rate": 0.0003,
    "epochs": 12,
    "optimizer": "adam",
    "device": "cpu"
}

93.33%
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 16,
    "learning_rate": 0.0003,
    "epochs": 15,
    "optimizer": "adam",
    "device": "cpu"
}

93.33%
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 12,
    "learning_rate": 0.0003,
    "epochs": 12,
    "optimizer": "adam",
    "device": "cpu"
}

93.33%
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 32,
    "learning_rate": 0.0003,
    "epochs": 12,
    "optimizer": "adam",
    "device": "cpu"
}

90%
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 32,
    "learning_rate": 0.0003,
    "epochs": 15,
    "optimizer": "adam",
    "device": "cpu"
}

93.33%
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 32,
    "learning_rate": 0.0003,
    "epochs": 20,
    "optimizer": "adam",
    "device": "cpu"
}

92.50%
dropout de 5
CONFIG = {
    "dataset_path": "datasets",
    "batch_size": 16,
    "learning_rate": 0.0003,
    "epochs": 12,
    "optimizer": "adam",
    "device": "cpu"
}
"""
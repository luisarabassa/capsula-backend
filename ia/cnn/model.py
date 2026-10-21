import torch.nn as nn
from torchvision import models

class CNN(nn.Module):
    def __init__(self):
        super().__init__()

        efficientnet = models.efficientnet_v2_s(weights=models.EfficientNet_V2_S_Weights.DEFAULT)

        for param in efficientnet.parameters():
            param.requires_grad = False

        for param in efficientnet.features[7].parameters():
            param.requires_grad = True

        efficientnet.classifier = nn.Sequential(
            nn.Dropout(0.3),
            nn.Linear(1280, 256), 
            nn.GELU(),
            nn.Dropout(0.3),
            nn.Linear(256, 6)
        )

        self.network = efficientnet

    def forward(self, x):
        return self.network(x)
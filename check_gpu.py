import torch

if torch.cuda.is_available():
    print("GPU Name:", torch.cuda.get_device_name(0))
    print(f"Compute Capability: {torch.cuda.get_device_capability(0)}")
else:
    print("No CUDA GPU detected.")
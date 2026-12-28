import kagglehub

path = kagglehub.dataset_download(
    "jeromeblanchet/yale-universitys-spider-10-nlp-dataset",
    output_dir=r"D:\text-to-sql\ml\raw",
)
print("Path to dataset files:", path)

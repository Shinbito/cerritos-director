from rfdetr import RFDETRMedium

if __name__ == "__main__":
    modelo = RFDETRMedium()
    modelo.train(
        dataset_dir="dataset",
        epochs=50,
        batch_size=4,
        grad_accum_steps=4,
        lr=1e-4,
        output_dir="resultados",
        num_workers=0,
    )
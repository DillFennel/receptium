FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HF_HOME=/opt/huggingface
COPY ai-service/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements.txt
COPY ai-service/app.py ai-service/build_dictionaries.py ai-service/extra_aliases.csv ai-service/exclude.txt ./
COPY data/ingredient-catalog.json ./ingredient-catalog.json
RUN python build_dictionaries.py --catalog ingredient-catalog.json \
    && python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('deepvk/USER2-small')"
ENV HF_HUB_OFFLINE=1 ALLOW_DEBUG=0
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]

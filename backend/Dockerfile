FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./backend
COPY assets/photobooth ./assets/photobooth
COPY photobooth.js force.js locketv3.module ./
ENV PHOTOBOOTH_BIND=0.0.0.0 PORT=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
CMD ["python", "backend/server.py"]

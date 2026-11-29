FROM flyway/flyway:10-alpine
COPY sql /flyway/migrations
COPY migrate-all.sh /usr/local/bin/migrate-all.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/migrate-all.sh"]
